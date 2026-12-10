import type { MailHost } from "@mailflare/plugin-sdk/mail";
import { requireAwsConfig } from "./config";
import { parseSesNotification, safeEqual, type SnsEnvelope } from "./notification";
import { getSesReceivingState, SES_OBJECT_PREFIX } from "./receiving";
import { deleteObject, getObject } from "./s3";
import { verifySnsSignature } from "./sns-signature";

/**
 * Amazon SNS endpoint for SES inbound mail. SNS posts JSON as text/plain.
 * Trust comes from four things: the secret token in the URL that only the subscription
 * we created knows, the SNS signature checked against Amazon's published certificate
 * (with a freshness window), the topic ARN matching ours, and the message itself being
 * read from our own S3 bucket with our credentials, so a forged notification cannot
 * inject content.
 */
export async function handleSesInbound(host: MailHost, request: Request): Promise<Response> {
	const state = await getSesReceivingState(host);
	const token = new URL(request.url).searchParams.get("token") ?? "";
	if (!state || !safeEqual(token, state.token)) return Response.json({ error: "Forbidden" }, { status: 403 });

	let envelope: SnsEnvelope;
	try { envelope = JSON.parse(await request.text()) as SnsEnvelope; } catch { return Response.json({ error: "Invalid body" }, { status: 400 }); }
	if (envelope.TopicArn !== state.topicArn) return Response.json({ error: "Unknown topic" }, { status: 403 });
	if (!await verifySnsSignature(envelope)) return Response.json({ error: "Invalid signature" }, { status: 403 });

	if (envelope.Type === "SubscriptionConfirmation") {
		const url = envelope.SubscribeURL ? new URL(envelope.SubscribeURL) : null;
		if (!url || url.protocol !== "https:" || !/^sns\.[a-z0-9-]+\.amazonaws\.com$/.test(url.hostname)) {
			return Response.json({ error: "Invalid subscription URL" }, { status: 400 });
		}
		const confirmed = await fetch(url);
		return Response.json({ confirmed: confirmed.ok }, { status: confirmed.ok ? 200 : 502 });
	}
	if (envelope.Type !== "Notification") return Response.json({ ignored: true });

	const notification = parseSesNotification(envelope.Message ?? "");
	if (!notification) return Response.json({ ignored: true });
	if (notification.bucket !== state.bucket || !notification.key.startsWith(SES_OBJECT_PREFIX)) {
		return Response.json({ error: "Unexpected object" }, { status: 400 });
	}

	// A captured, still-fresh notification replays only once: remember delivered MessageIds.
	const seenKey = envelope.MessageId ? `sns-seen/${envelope.MessageId.replace(/[^A-Za-z0-9-]/g, "")}` : null;
	if (seenKey && await host.bucket.head(seenKey)) return Response.json({ ignored: "Already processed" });

	const config = await requireAwsConfig(host);
	if (notification.virusFailed) {
		await deleteObject(config, state.bucket, notification.key);
		return Response.json({ dropped: "Message failed the virus scan" });
	}
	const raw = await getObject(config, state.bucket, notification.key);
	const result = await host.intake({ from: notification.from, recipients: notification.recipients, raw, headers: notification.headers, verdicts: notification.verdicts });
	// Only after intake succeeded: a failure above returns 500 so SNS retries with the object intact.
	await deleteObject(config, state.bucket, notification.key);
	if (seenKey) await host.bucket.put(seenKey, new Uint8Array(0));
	return Response.json(result);
}
