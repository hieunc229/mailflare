import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import { getEmailAddress } from "@/lib/email/address";

type Builder = {
	from: string | { name?: string; email: string };
	to: string | string[];
	cc?: string | string[];
	bcc?: string | string[];
	replyTo?: string | { name?: string; email: string };
	subject: string;
	headers?: Record<string, string>;
	text?: string;
	html?: string;
	attachments?: Array<{ filename: string; type: string; content: ArrayBuffer | ArrayBufferView | string; disposition?: string; contentId?: string }>;
};

export type MailerConfig =
	| { kind: "smtp"; url: string }
	| { kind: "cloudflare"; accountId: string; token: string }
	| { kind: "none" };

function addressString(value: string | { name?: string; email: string }): string {
	if (typeof value === "string") return value;
	return value.name ? `"${value.name.replace(/"/g, '\\"')}" <${value.email}>` : value.email;
}

function messageIdFor(from: Builder["from"]): string {
	const domain = getEmailAddress(addressString(from)).split("@")[1] || "mailflare.local";
	return `<${crypto.randomUUID()}@${domain}>`;
}

/**
 * The `send_email` binding's builder API over SMTP (any provider, or your
 * own MTA) or Cloudflare's Email Sending REST endpoint. Over SMTP a
 * Message-ID is generated here; Cloudflare rejects a custom one (error 10202)
 * and returns the id it assigned, as on Workers.
 */
export class Mailer {
	private transporter: Transporter | null = null;

	constructor(private readonly config: MailerConfig) {
		if (config.kind === "smtp") {
			// Self-signed relays are common on private networks; opt in explicitly.
			const rejectUnauthorized = process.env.SMTP_TLS_REJECT_UNAUTHORIZED !== "false";
			this.transporter = nodemailer.createTransport({ url: config.url, tls: { rejectUnauthorized } });
		}
	}

	get kind() {
		return this.config.kind;
	}

	get configured() {
		return this.config.kind !== "none";
	}

	async send(message: Builder): Promise<{ messageId: string }> {
		const messageId = message.headers?.["Message-ID"] ?? messageIdFor(message.from);
		const headers = Object.fromEntries(Object.entries(message.headers ?? {}).filter(([key]) => key.toLowerCase() !== "message-id"));

		if (this.config.kind === "smtp" && this.transporter) {
			await this.transporter.sendMail({
				from: addressString(message.from),
				to: message.to,
				cc: message.cc,
				bcc: message.bcc,
				replyTo: message.replyTo ? addressString(message.replyTo) : undefined,
				subject: message.subject,
				text: message.text,
				html: message.html,
				headers,
				messageId,
				attachments: (message.attachments ?? []).map((attachment) => ({
					filename: attachment.filename,
					contentType: attachment.type,
					content: toBuffer(attachment.content),
					contentDisposition: attachment.disposition === "inline" ? "inline" : "attachment",
					cid: attachment.contentId ?? undefined,
				})),
			});
			return { messageId };
		}

		if (this.config.kind === "cloudflare") {
			const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${this.config.accountId}/email/sending/send`, {
				method: "POST",
				headers: { Authorization: `Bearer ${this.config.token}`, "Content-Type": "application/json" },
				body: JSON.stringify({
					from: addressString(message.from),
					to: message.to,
					cc: message.cc,
					bcc: message.bcc,
					reply_to: message.replyTo ? addressString(message.replyTo) : undefined,
					subject: message.subject,
					text: message.text,
					html: message.html,
					headers: Object.keys(headers).length ? headers : undefined,
					attachments: (message.attachments ?? []).map((attachment) => ({
						filename: attachment.filename,
						type: attachment.type,
						content: base64(toBuffer(attachment.content)),
						disposition: attachment.disposition === "inline" ? "inline" : "attachment",
						...(attachment.contentId ? { content_id: attachment.contentId } : {}),
					})),
				}),
			});
			if (!response.ok) {
				const detail = await response.text().catch(() => "");
				throw new Error(`Cloudflare Email Sending failed (${response.status}): ${detail.slice(0, 300)}`);
			}
			// The mail is already accepted here, so an unreadable body must not fail the send.
			const sent = (await response.json().catch(() => null)) as { result?: { message_id?: string } } | null;
			return { messageId: sent?.result?.message_id || messageId };
		}

		throw new Error("Outbound mail is not configured. Set SMTP_URL, or CF_ACCOUNT_ID and CF_TOKEN.");
	}

	/** Relay a raw RFC 5322 message unchanged, for forwarding rules. SMTP only. */
	async sendRaw(envelopeFrom: string, to: string, raw: Buffer): Promise<boolean> {
		if (!this.transporter) return false;
		await this.transporter.sendMail({ envelope: { from: envelopeFrom, to }, raw });
		return true;
	}
}

function base64(buffer: Buffer): string {
	return (buffer as unknown as { toString(encoding: string): string }).toString("base64");
}

function toBuffer(content: ArrayBuffer | ArrayBufferView | string): Buffer {
	if (typeof content === "string") return Buffer.from(content);
	if (content instanceof ArrayBuffer) return Buffer.from(new Uint8Array(content));
	return Buffer.from(content.buffer, content.byteOffset, content.byteLength);
}

/** SMTP_URL wins; otherwise Cloudflare Email Sending when the account id and token are both set. */
export function mailerConfigFromEnv(): MailerConfig {
	const read = (name: string) => process.env[name]?.trim() || undefined;
	const smtp = read("SMTP_URL");
	if (smtp) return { kind: "smtp", url: smtp };
	const accountId = read("CF_ACCOUNT_ID");
	const token = read("CF_TOKEN");
	if (accountId && token) return { kind: "cloudflare", accountId, token };
	return { kind: "none" };
}

export function openMailer(config: MailerConfig): SendEmail & Mailer {
	return new Mailer(config) as unknown as SendEmail & Mailer;
}
