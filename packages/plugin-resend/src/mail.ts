import { defineMailConnector } from "@mailflare/plugin-sdk/mail";
import { getResendDomainStatus, removeResendConfig } from "./domain";
import { getResendEventsSecret, processResendEvent, type ResendEventRequest } from "./events";
import { getResendClient, getResendKeyStatus } from "./key";
import { getResendReceivingView, hasResendReceivingConfig, removeResendReceiving, setupResendReceiving } from "./receiving";
import { resendRoutes } from "./routes";
import { sendWithResend, type ResendSendConfig } from "./send";

export default defineMailConnector<ResendSendConfig>({
	provider: "resend",
	name: "Resend",
	env: ["RESEND_API_KEY", "RESEND_BASE_URL", "RESEND_CUSTOM_MESSAGE_ID", "RESEND_OMIT_HEADERS"],
	settings: ["resendApiKey", "resendWebhookId", "resendWebhookSecret", "resendEventsWebhookId", "resendEventsWebhookSecret"],
	configure: async (host) => ({ apiKey: (await getResendClient(host)).apiKey, env: host.env }),
	send: sendWithResend,
	sending: { remove: removeResendConfig },
	receiving: {
		setup: setupResendReceiving,
		view: getResendReceivingView,
		presence: hasResendReceivingConfig,
		remove: removeResendReceiving,
	},
	routes: resendRoutes,
	queries: {
		keyStatus: async (host) => {
			const { configured, source } = await getResendKeyStatus(host);
			return { configured, source };
		},
		domainStatus: getResendDomainStatus,
		eventsConfigured: async (host) => !!(await getResendEventsSecret(host)),
		processEvent: (host, request: ResendEventRequest) => processResendEvent(host, request),
	},
});
