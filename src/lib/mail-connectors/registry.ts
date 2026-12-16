import type { ConnectorDomain, ConnectorProvider, ConnectorRouteInput, MailConnector, MailHost } from "@mailflare/plugin-sdk/mail";
import { mailConnectors } from "@/plugins/generated-mail";
import { createMailHost } from "./host";

const NAMES: Record<string, string> = { cloudflare: "Cloudflare Email", resend: "Resend", ses: "Amazon SES", smtp: "SMTP", imap: "IMAP" };

export class MissingConnectorError extends Error {
	constructor(provider: ConnectorProvider) {
		super(`The ${NAMES[provider] ?? provider} connector is not in this build. Install it on Admin → Plugins and redeploy.`);
	}
}

export function findMailConnector(provider: ConnectorProvider): MailConnector | undefined {
	return mailConnectors.find((connector) => connector.provider === provider);
}

/** The connector and its host; throws `MissingConnectorError` when the build lacks it. */
export function mailConnector(env: CloudflareEnv, provider: ConnectorProvider): { connector: MailConnector; host: MailHost } {
	const connector = findMailConnector(provider);
	if (!connector) throw new MissingConnectorError(provider);
	return { connector, host: createMailHost(env, connector) };
}

/** A provider endpoint. Without the connector it is 404, so the provider retries after a redeploy. */
export async function connectorRoute(env: CloudflareEnv, provider: ConnectorProvider, name: string, input: ConnectorRouteInput = {}): Promise<Response> {
	const connector = findMailConnector(provider);
	if (!connector?.routes[name]) return Response.json({ error: new MissingConnectorError(provider).message }, { status: 404 });
	return connector.routes[name](createMailHost(env, connector), input);
}

/** A connector's answer, or `fallback` when the build lacks it. */
export async function connectorQuery<T>(env: CloudflareEnv, provider: ConnectorProvider, name: string, fallback: T, ...args: unknown[]): Promise<T> {
	const connector = findMailConnector(provider);
	if (!connector?.queries[name]) return fallback;
	return (await connector.queries[name](createMailHost(env, connector), ...args)) as T;
}

export async function connectorReceivingPresence(env: CloudflareEnv, provider: ConnectorProvider, domain: ConnectorDomain): Promise<boolean | null> {
	const connector = findMailConnector(provider);
	return connector ? connector.receiving.presence(createMailHost(env, connector), domain) : null;
}
