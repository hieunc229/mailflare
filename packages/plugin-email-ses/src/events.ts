import { mapSesNotification, type MailHost } from "@mailflare/plugin-sdk/mail";
import { getSesFeedState } from "./feed";
import { safeEqual, type SnsEnvelope } from "./notification";
import { verifySnsSignature } from "./sns-signature";

/** Bounce and complaint events are a few KB; anything bigger is not from SNS. */
export const MAX_EVENT_BYTES = 256 * 1024;

export type EventResult = { status: number; body: Record<string, unknown> };
export type VerifySignature = (envelope: SnsEnvelope) => Promise<boolean>;

const bytes = (text: string) => new TextEncoder().encode(text).byteLength;
const markerKey = (id: string) => `sns-seen/${id.replace(/[^A-Za-z0-9_-]/g, "")}`;

/**
 * SES bounce and complaint notifications over SNS. Same trust chain as the inbound endpoint: the URL
 * token only our subscription knows, our topic ARN, then Amazon's signature. The signature check is
 * a parameter so tests need no certificate.
 */
export async function processSesFeedback(
	host: MailHost,
	request: { token: string; body: string },
	verifySignature: (envelope: SnsEnvelope) => Promise<boolean> = verifySnsSignature,
): Promise<EventResult> {
	const state = await getSesFeedState(host);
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

	if (await host.suppressions.mode() === "off") return { status: 200, body: { recorded: 0 } };
	const seen = envelope.MessageId ? markerKey(envelope.MessageId) : null;
	if (seen && await host.bucket.head(seen)) return { status: 200, body: { ignored: "Already processed" } };
	const mapped = mapSesNotification(envelope.Message ?? "");
	const recorded = mapped ? await host.suppressions.record({ sender: mapped.sender, source: "ses", entries: mapped.entries }) : 0;
	if (seen) await host.bucket.put(seen, new Uint8Array(0));
	return { status: 200, body: { recorded } };
}
