import { defineMailConnector, getEmailAddress, type MailHost } from "@mailflare/plugin-sdk/mail";
import { checkSmtp, sendSmtp, type SmtpConfig, type SmtpSecurity } from "./client";
import { buildMime, envelopeAddress } from "./mime";

const PORT_FOR: Record<SmtpSecurity, number> = { tls: 465, starttls: 587, none: 25 };

function readConfig(host: MailHost): SmtpConfig {
	const hostname = host.env.SMTP_HOST?.trim();
	if (!hostname) throw new Error("Set SMTP_HOST (and SMTP_USER, SMTP_PASSWORD) to send through SMTP, or choose another sending provider.");
	const raw = (host.env.SMTP_SECURITY ?? "starttls").trim().toLowerCase();
	if (raw !== "tls" && raw !== "starttls" && raw !== "none") throw new Error("SMTP_SECURITY must be tls, starttls or none");
	const port = host.env.SMTP_PORT ? Number(host.env.SMTP_PORT) : PORT_FOR[raw];
	if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("SMTP_PORT is not a valid port");
	return { hostname, port, security: raw, username: host.env.SMTP_USER?.trim() || undefined, password: host.env.SMTP_PASSWORD, clientName: "mailflare.local", connect: (options) => host.connect(options) };
}

export default defineMailConnector<SmtpConfig>({
	provider: "smtp",
	/** Its entry in the system mail senders register: system mail is sent from this address when its domain sends through this provider. */
	systemMail: { variable: "SMTP_SYSTEM_EMAIL_FROM" },
	name: "SMTP",
	env: ["SMTP_HOST", "SMTP_PORT", "SMTP_SECURITY", "SMTP_USER", "SMTP_PASSWORD"],
	settings: [],
	configure: async (host) => readConfig(host),
	send: async (config, message) => {
		const sender = getEmailAddress(message.from);
		const domain = sender.slice(sender.lastIndexOf("@") + 1) || "mailflare.local";
		const messageId = message.headers?.["Message-ID"] ?? `<${crypto.randomUUID()}@${domain}>`;
		const recipients = [...message.to, ...(message.cc ?? []), ...(message.bcc ?? [])].map(envelopeAddress);
		await sendSmtp({ ...config, clientName: domain }, { from: envelopeAddress(message.from), to: [...new Set(recipients)] }, buildMime(message, messageId));
		return { messageId };
	},
	sending: { remove: async () => undefined },
	receiving: {
		setup: async () => undefined,
		view: async () => null,
		presence: async () => null,
		remove: async () => undefined,
	},
	routes: {},
	queries: {
		/** Whether the server settings are present, for the Domains page. */
		configured: async (host) => !!host.env.SMTP_HOST?.trim(),
		check: async (host) => {
			try {
				await checkSmtp(readConfig(host));
				return { ok: true as const };
			} catch (error) {
				return { ok: false as const, error: error instanceof Error ? error.message : "Could not reach the SMTP server" };
			}
		},
	},
});
