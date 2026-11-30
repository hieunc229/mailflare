import { safeEqual, type SnsEnvelope } from "@/lib/aws/ses-notification";
import { verifySnsSignature } from "@/lib/aws/sns-signature";
import { connectorQuery } from "@/lib/mail-connectors/registry";
import { getSesFeedState } from "./ses-feed";
import { getSuppressionMode, recordSuppressionEvents } from "./suppression";
import { mapSesNotification } from "./suppression-utils";

/** Bounce and complaint events are a few KB; anything bigger is not from Resend or SNS. */
export const MAX_EVENT_BYTES = 256 * 1024;

export type EventResult = { status: number; body: Record<string, unknown> };

const bytes = (text: string) => new TextEncoder().encode(text).byteLength;
const markerKey = (prefix: string, id: string) => `${prefix}${id.replace(/[^A-Za-z0-9_-]/g, "")}`;

/** Resend events, handled by its connector. Without the connector the endpoint is unavailable. */
export async function processResendEvent(
	env: CloudflareEnv,
	request: { body: string; headers: { id: string | null; timestamp: string | null; signature: string | null } },
): Promise<EventResult> {
	return connectorQuery<EventResult>(env, "resend", "processEvent", { status: 404, body: { error: "The Resend connector is not in this build" } }, request);
}

/**
 * SES bounce and complaint notifications over SNS. Same trust chain as the inbound endpoint: the URL
 * token only our subscription knows, our topic ARN, then Amazon's signature. The signature check is
 * a parameter so tests need no certificate.
 */
export async function processSesFeedback(
	env: CloudflareEnv,
	request: { token: string; body: string },
	verifySignature: (envelope: SnsEnvelope) => Promise<boolean> = verifySnsSignature,
): Promise<EventResult> {
	const state = await getSesFeedState(env);
	if (!state || !safeEqual(request.token, state.token)) return { status: 403, body: { error: "Forbidden" } };
	if (bytes(request.body) > MAX_EVENT_BYTES) return { status: 413, body: { error: "Body too large" } };
	let envelope: SnsEnvelope;
	try { envelope = JSON.parse(request.body) as SnsEnvelope; } catch { return { status: 400, body: { error: "Invalid body" } }; }
	if (envelope.TopicArn !== state.topicArn) return { status: 403, body: { error: "Unknown topic" } };
	if (!await verifySignature(envelope)) return { status: 403, body: { error: "Invalid signature" } };

	if (envelope.Type === "SubscriptionConfirmation") {
		let url: URL | null = null;
		try { url = envelope.SubscribeURL ? new URL(envelope.SubscribeURL) : null; } catch { url = null; }
		if (!url || url.protocol !== "https:" || !/^sns\.[a-z0-9-]+\.amazonaws\.com$/.test(url.hostname)) {
			return { status: 400, body: { error: "Invalid subscription URL" } };
		}
		const confirmed = await fetch(url);
		return { status: confirmed.ok ? 200 : 502, body: { confirmed: confirmed.ok } };
	}
	if (envelope.Type !== "Notification") return { status: 200, body: { ignored: true } };

	if (await getSuppressionMode(env) === "off") return { status: 200, body: { recorded: 0 } };
	const seen = envelope.MessageId ? markerKey("sns-seen/", envelope.MessageId) : null;
	if (seen && await env.BUCKET.head(seen)) return { status: 200, body: { ignored: "Already processed" } };
	const mapped = mapSesNotification(envelope.Message ?? "");
	const recorded = mapped ? await recordSuppressionEvents(env, { sender: mapped.sender, source: "ses", entries: mapped.entries }) : 0;
	if (seen) await env.BUCKET.put(seen, new Uint8Array(0));
	return { status: 200, body: { recorded } };
}
