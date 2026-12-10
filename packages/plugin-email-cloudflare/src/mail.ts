import { defineMailConnector } from "@mailflare/plugin-sdk/mail";
import { adaptCloudflareMessage } from "./inbound";
import { sendWithCloudflare, type CloudflareSendConfig } from "./send";

/**
 * Cloudflare as a mail provider: sending through the `EMAIL` binding and receiving through the Worker's `email`
 * export. Setting up Email Routing itself (zones, DNS, routing rules) stays in core, which owns the Cloudflare
 * account credentials, so this connector has no setup, view or cleanup of its own.
 */
export default defineMailConnector<CloudflareSendConfig>({
	provider: "cloudflare",
	/** Its entry in the system mail senders register: system mail is sent from this address when its domain sends through this provider. */
	systemMail: { variable: "CF_SYSTEM_EMAIL_FROM" },
	name: "Cloudflare Email",
	env: [],
	bindings: ["EMAIL"],
	settings: [],
	configure: async (host) => {
		const email = host.bindings.EMAIL as CloudflareSendConfig["email"] | undefined;
		if (!email) throw new Error("This installation has no EMAIL binding to send through. Check send_email in wrangler.jsonc, or choose another sending provider.");
		return { email };
	},
	send: sendWithCloudflare,
	sending: { remove: async () => undefined },
	inbound: { adapt: adaptCloudflareMessage },
	receiving: {
		setup: async () => undefined,
		view: async () => null,
		presence: async () => null,
		remove: async () => undefined,
	},
	routes: {},
	queries: {},
});
