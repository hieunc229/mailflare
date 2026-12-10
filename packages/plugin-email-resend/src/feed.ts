import { isPublicHttps, type MailHost } from "@mailflare/plugin-sdk/mail";
import { createResendWebhook, deleteResendWebhook, listResendWebhooks } from "./api";
import { getResendEventsSecret } from "./events";
import { getResendClient } from "./key";

export const resendEventsUrl = (origin: string) => `${origin.replace(/\/$/, "")}/api/provider-events/resend`;
const EVENTS = ["email.bounced", "email.complained"];

async function store(host: MailHost, id: string | null, secret: string | null): Promise<void> {
	await host.settings.set({ resendEventsWebhookId: id, resendEventsWebhookSecret: secret });
}

/**
 * Registers a second Resend webhook, separate from the receiving one, for bounces and complaints.
 * Resend shows the signing secret only at creation, so a hook we hold no secret for is replaced.
 */
export async function setupResendFeed(host: MailHost, origin: string): Promise<void> {
	if (!isPublicHttps(origin)) {
		throw new Error("Resend delivers events by calling this app over public HTTPS. Set APP_URL to your public address (localhost will not work).");
	}
	const client = await getResendClient(host);
	const endpoint = resendEventsUrl(origin);
	const existing = (await listResendWebhooks(client)).find((webhook) => webhook.endpoint === endpoint);
	if (existing && await getResendEventsSecret(host)) return;
	if (existing) await deleteResendWebhook(client, existing.id);
	const created = await createResendWebhook(client, endpoint, EVENTS);
	await store(host, created.id, created.signing_secret);
}

export async function removeResendFeed(host: MailHost): Promise<void> {
	const { resendEventsWebhookId: id } = await host.settings.get("resendEventsWebhookId");
	if (id) await deleteResendWebhook(await getResendClient(host), id).catch(() => undefined);
	await store(host, null, null);
}
