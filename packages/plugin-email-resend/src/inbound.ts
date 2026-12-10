import { getEmailAddress, getEmailAddressList, readRawBody, RequestBodyTooLargeError, type MailHost } from "@mailflare/plugin-sdk/mail";
import { getReceivedEmail } from "./api";
import { getResendClient } from "./key";
import { getResendWebhookSecret } from "./receiving";
import { verifySvixSignature } from "./svix";

type ReceivedEvent = { type?: string; data?: { email_id?: string; id?: string } };

/**
 * Resend's `email.received` webhook. The event only names the message, so fetch
 * it, download the raw MIME and run it through the normal intake. Authenticated
 * by the Svix signature of the secret Resend returned when the webhook was created.
 */
export async function handleResendInbound(host: MailHost, request: Request): Promise<Response> {
	const secret = await getResendWebhookSecret(host);
	if (!secret) return Response.json({ error: "Resend receiving is not set up" }, { status: 503 });
	// The webhook event only names the message; cap the body before the signature is checked.
	let body: string;
	try {
		body = new TextDecoder().decode(await readRawBody(request, 256 * 1024));
	} catch (error) {
		if (error instanceof RequestBodyTooLargeError) return Response.json({ error: "Request body is too large" }, { status: 413 });
		throw error;
	}
	const valid = await verifySvixSignature(secret, {
		id: request.headers.get("svix-id"),
		timestamp: request.headers.get("svix-timestamp"),
		signature: request.headers.get("svix-signature"),
	}, body);
	if (!valid) return Response.json({ error: "Invalid signature" }, { status: 401 });

	let event: ReceivedEvent;
	try { event = JSON.parse(body) as ReceivedEvent; } catch { return Response.json({ error: "Invalid body" }, { status: 400 }); }
	if (event.type !== "email.received") return Response.json({ ignored: true });
	const emailId = event.data?.email_id ?? event.data?.id;
	if (!emailId) return Response.json({ error: "Missing email id" }, { status: 400 });

	const client = await getResendClient(host);
	const email = await getReceivedEmail(client, emailId);
	const download = email.raw?.download_url;
	if (!download) return Response.json({ error: "Resend did not provide the raw message" }, { status: 502 });
	const rawResponse = await fetch(download);
	if (!rawResponse.ok) return Response.json({ error: "Could not download the raw message" }, { status: 502 });

	const recipients = [...(email.to ?? []), ...(email.cc ?? []), ...(email.bcc ?? [])].flatMap((value) => getEmailAddressList(value));
	const result = await host.intake({ from: getEmailAddress(email.from), recipients, raw: await rawResponse.arrayBuffer() });
	return Response.json(result);
}
