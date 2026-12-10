import { connectorQuery } from "@mailflare/plugin-sdk/host/lib/mail-connectors/registry";

export type EventResult = { status: number; body: Record<string, unknown> };

/** Replay markers for handled Resend events; the daily raw sweep removes old ones. */
export const RESEND_EVENT_MARKER_PREFIX = "provider-events/resend/";
const missing = (name: string): EventResult => ({ status: 404, body: { error: `The ${name} connector is not in this build` } });

/** Resend events, handled by its connector. Without the connector the endpoint is unavailable. */
export async function processResendEvent(
	env: CloudflareEnv,
	request: { body: string; headers: { id: string | null; timestamp: string | null; signature: string | null } },
): Promise<EventResult> {
	return connectorQuery<EventResult>(env, "resend", "processEvent", missing("Resend"), request);
}

/** SES events over SNS, handled by its connector. The signature check is a parameter so tests need no certificate. */
export async function processSesFeedback(
	env: CloudflareEnv,
	request: { token: string; body: string },
	verifySignature?: (envelope: object) => Promise<boolean>,
): Promise<EventResult> {
	return connectorQuery<EventResult>(env, "ses", "processEvent", missing("Amazon SES"), request, verifySignature);
}
