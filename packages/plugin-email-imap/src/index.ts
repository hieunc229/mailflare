import { definePlugin } from "@mailflare/plugin-sdk";

const REQUIRED = ["IMAP_HOST", "IMAP_USER", "IMAP_PASSWORD"];

export default definePlugin({
	id: "email-imap",
	version: "1.0.0",
	mailflare: ">=0.1.0",
	name: "IMAP",
	capabilities: ["env"],
	env: ["IMAP_HOST", "IMAP_PORT", "IMAP_SECURITY", "IMAP_USER", "IMAP_PASSWORD", "IMAP_MAILBOX"],
	registers: {
		"setup.checks": [
			{
				id: "variables",
				title: "IMAP mailbox settings",
				// Configured by environment variables only, so a missing one is the whole story. A domain only uses it once selected.
				run: (ctx) => {
					const missing = REQUIRED.filter((name) => !ctx.env?.[name]?.trim());
					return missing.length
						? { status: "warning", message: `Not set: ${missing.join(", ")}`, fix: "Set them on the server, then choose IMAP on a domain's page." }
						: { status: "ok", message: "Settings are present" };
				},
			},
		],
	},
});
