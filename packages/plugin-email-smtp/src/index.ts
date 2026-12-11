import { definePlugin } from "@mailflare/plugin-sdk";

const REQUIRED = ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD"];

export default definePlugin({
	id: "email-smtp",
	version: "1.0.0",
	mailflare: ">=0.1.0",
	name: "SMTP",
	capabilities: ["env"],
	env: ["SMTP_HOST", "SMTP_PORT", "SMTP_SECURITY", "SMTP_USER", "SMTP_PASSWORD"],
	registers: {
		"setup.checks": [
			{
				id: "variables",
				title: "SMTP server settings",
				// Configured by environment variables only, so a missing one is the whole story. A domain only uses it once selected.
				run: (ctx) => {
					const missing = REQUIRED.filter((name) => !ctx.env?.[name]?.trim());
					return missing.length
						? { status: "warning", message: `Not set: ${missing.join(", ")}`, fix: "Set them on the server, then choose SMTP on a domain's page." }
						: { status: "ok", message: "Settings are present" };
				},
			},
		],
	},
});
