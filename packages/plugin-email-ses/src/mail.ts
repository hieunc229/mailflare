import type { AwsConfig } from "@mailflare/plugin-sdk/aws";
import { defineMailConnector, type ConnectorDomain } from "@mailflare/plugin-sdk/mail";
import { getAwsConfig, getAwsConfigStatus, requireAwsConfig } from "./config";
import { processSesFeedback, type VerifySignature } from "./events";
import { getSesFeedState } from "./feed";
import { getSesReceivingView, hasSesReceivingConfig, removeSesReceiving, setupSesReceiving } from "./receiving";
import { sesRoutes } from "./routes";
import { removeSesSending } from "./sending";
import { getSesIdentity, sendSesEmail } from "./ses";
import { AWS_IAM_POLICY } from "./validate";

export default defineMailConnector<AwsConfig>({
	provider: "ses",
	/** Its entry in the system mail senders register: system mail is sent from this address when its domain sends through this provider. */
	systemMail: { variable: "SES_SYSTEM_EMAIL_FROM" },
	name: "Amazon SES",
	env: ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_REGION", "AWS_DEFAULT_REGION"],
	settings: ["awsConfig", "sesReceiving", "sesFeedback"],
	configure: requireAwsConfig,
	send: (config, message) => sendSesEmail(config, message),
	sending: { remove: removeSesSending },
	receiving: {
		setup: setupSesReceiving,
		view: getSesReceivingView,
		presence: hasSesReceivingConfig,
		remove: removeSesReceiving,
	},
	routes: sesRoutes,
	queries: {
		configured: async (host) => !!(await getAwsConfig(host)),
		credentials: async (host) => ({ status: await getAwsConfigStatus(host), policy: AWS_IAM_POLICY }),
		identity: async (host, domain: ConnectorDomain) => {
			const config = await getAwsConfig(host);
			if (!config) return null;
			try { return await getSesIdentity(config, domain.hostname); } catch { return null; }
		},
		feed: async (host) => {
			const state = await getSesFeedState(host);
			return state ? { identities: state.identities } : null;
		},
		processEvent: (host, request: { token: string; body: string }, verify?: VerifySignature) => processSesFeedback(host, request, verify),
	},
});
