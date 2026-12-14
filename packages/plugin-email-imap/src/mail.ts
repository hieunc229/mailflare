import { defineMailConnector, type MailHost } from "@mailflare/plugin-sdk/mail";
import { openImap, type ImapConfig, type ImapSecurity } from "./client";
import { queueSentCopy } from "./outbox";
import { pollImap } from "./poll";

const PORT_FOR: Record<ImapSecurity, number> = { tls: 993, starttls: 143, none: 143 };

function readConfig(host: MailHost): ImapConfig {
	const hostname = host.env.IMAP_HOST?.trim();
	const username = host.env.IMAP_USER?.trim();
	if (!hostname || !username || !host.env.IMAP_PASSWORD) throw new Error("Set IMAP_HOST, IMAP_USER and IMAP_PASSWORD to receive through IMAP, or choose another receiving provider.");
	const security = (host.env.IMAP_SECURITY ?? "tls").trim().toLowerCase();
	if (security !== "tls" && security !== "starttls" && security !== "none") throw new Error("IMAP_SECURITY must be tls, starttls or none");
	const port = host.env.IMAP_PORT ? Number(host.env.IMAP_PORT) : PORT_FOR[security];
	if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("IMAP_PORT is not a valid port");
	return { hostname, port, security, username, password: host.env.IMAP_PASSWORD, mailbox: host.env.IMAP_MAILBOX?.trim() || "INBOX", allFolders: !host.env.IMAP_MAILBOX?.trim(), connect: (options) => host.connect(options) };
}

async function check(host: MailHost): Promise<void> {
	const { session } = await openImap(readConfig(host));
	await session.close();
}

export default defineMailConnector<ImapConfig>({
	provider: "imap",
	name: "IMAP",
	env: ["IMAP_HOST", "IMAP_PORT", "IMAP_SECURITY", "IMAP_USER", "IMAP_PASSWORD", "IMAP_MAILBOX"],
	settings: [],
	configure: async (host) => readConfig(host),
	send: async () => {
		throw new Error("IMAP only receives mail. Choose SMTP or another provider for sending.");
	},
	sending: { remove: async () => undefined },
	poll: async (host) => pollImap(host, readConfig(host)),
	saveSent: queueSentCopy,
	receiving: {
		// Nothing to publish: the mailbox already receives the mail. Setup proves the login works.
		setup: async (host) => check(host),
		view: async (host) => {
			try {
				await check(host);
				return { ok: true, mailbox: host.env.IMAP_MAILBOX?.trim() || "All folders", host: host.env.IMAP_HOST };
			} catch (error) {
				return { ok: false, error: error instanceof Error ? error.message : "Could not reach the IMAP server" };
			}
		},
		presence: async () => false,
		remove: async () => undefined,
	},
	routes: {},
	queries: {
		configured: async (host) => !!(host.env.IMAP_HOST?.trim() && host.env.IMAP_USER?.trim() && host.env.IMAP_PASSWORD),
	},
});
