import { mapResendEvent, type MailHost } from "@mailflare/plugin-sdk/mail";
import { verifySvixSignature } from "./svix";

/** Bounce and complaint events are a few KB; anything bigger is not from Resend. */
export const MAX_EVENT_BYTES = 256 * 1024;

export type ResendEventRequest = { body: string; headers: { id: string | null; timestamp: string | null; signature: string | null } };
export type EventResult = { status: number; body: Record<string, unknown> };

const bytes = (text: string) => new TextEncoder().encode(text).byteLength;
const markerKey = (id: string) => `provider-events/resend/${id.replace(/[^A-Za-z0-9_-]/g, "")}`;

export async function getResendEventsSecret(host: MailHost): Promise<string | null> {
	try {
		return (await host.settings.get("resendEventsWebhookSecret")).resendEventsWebhookSecret;
	} catch {
		return null;
	}
}

/**
 * Resend `email.bounced` / `email.complained`, signed with the secret of the separate events webhook.
 * A captured request replays only once: the svix-id is remembered in the bucket after it was handled.
 * Mode "off" still verifies, then answers 200 without recording (so Resend stops retrying) and without
 * touching the bucket: the marker only prevents double counting, and nothing is counted while off.
 */
export async function processResendEvent(host: MailHost, request: ResendEventRequest): Promise<EventResult> {
	const secret = await getResendEventsSecret(host);
	if (!secret) return { status: 503, body: { error: "Resend bounce events are not set up" } };
	if (bytes(request.body) > MAX_EVENT_BYTES) return { status: 413, body: { error: "Body too large" } };
	if (!await verifySvixSignature(secret, request.headers, request.body)) return { status: 401, body: { error: "Invalid signature" } };

	if (await host.suppressions.mode() === "off") return { status: 200, body: { recorded: 0 } };

	const seen = request.headers.id ? markerKey(request.headers.id) : null;
	if (seen && await host.bucket.head(seen)) return { status: 200, body: { ignored: "Already processed" } };

	let event: unknown;
	try { event = JSON.parse(request.body); } catch { return { status: 400, body: { error: "Invalid body" } }; }
	const mapped = mapResendEvent(event);
	const recorded = mapped ? await host.suppressions.record({ sender: mapped.sender, source: "resend", entries: mapped.entries }) : 0;
	if (seen) await host.bucket.put(seen, new Uint8Array(0));
	return { status: 200, body: { recorded } };
}
