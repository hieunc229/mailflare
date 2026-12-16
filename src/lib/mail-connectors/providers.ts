import type { ConnectorProvider } from "@mailflare/plugin-sdk/mail";
import { mailConnectors } from "@/plugins/generated-mail";

/**
 * The mail providers a domain can choose. Five ship with Mailflare and are always accepted by name (their
 * connector may still be missing from a build, which later answers with `MissingConnectorError`). Every other
 * provider is a connector plugin: listing the plugin in `mailflare.config.json` is all it takes.
 */
export const BUILTIN_SENDING_PROVIDERS = ["cloudflare", "resend", "ses", "smtp"] as const;
export const BUILTIN_RECEIVING_PROVIDERS = ["cloudflare", "resend", "ses", "imap"] as const;

export type MailDirection = "sending" | "receiving";

/** The shape of an id. Whatever a domain stores must match it. */
export const PROVIDER_ID = /^[a-z][a-z0-9-]{0,40}$/;

export type ListedMailProvider = {
	id: ConnectorProvider;
	name: string;
	description: string | null;
	sends: boolean;
	receives: boolean;
	/** One of the five that ship with Mailflare, which have their own screens on the Domains page. */
	builtin: boolean;
};

const builtinIds = new Set<string>([...BUILTIN_SENDING_PROVIDERS, ...BUILTIN_RECEIVING_PROVIDERS]);

/** The connectors of this build that can do `direction`, in build order. Their own plugins decide the name. */
export function listMailProviders(): ListedMailProvider[] {
	return mailConnectors.map((connector) => ({
		id: connector.provider,
		name: connector.name,
		description: connector.description ?? null,
		sends: connector.sends !== false,
		receives: connector.receives !== false,
		builtin: builtinIds.has(connector.provider),
	}));
}

/** Whether `id` may be saved as a domain's provider for `direction`. `none` always may. */
export function isMailProvider(id: string, direction: MailDirection): boolean {
	if (id === "none") return true;
	if (!PROVIDER_ID.test(id)) return false;
	if ((direction === "sending" ? BUILTIN_SENDING_PROVIDERS : BUILTIN_RECEIVING_PROVIDERS).includes(id as never)) return true;
	return listMailProviders().some((provider) => provider.id === id && (direction === "sending" ? provider.sends : provider.receives));
}

/** The error text for a domain request that names a provider this build does not have, or null when both are fine. */
export function unknownProviderMessage(input: { sendingProvider?: string; receivingProvider?: string }): string | null {
	if (input.sendingProvider !== undefined && !isMailProvider(input.sendingProvider, "sending")) return `Unknown sending provider "${input.sendingProvider}". Add its plugin to mailflare.config.json.`;
	if (input.receivingProvider !== undefined && !isMailProvider(input.receivingProvider, "receiving")) return `Unknown receiving provider "${input.receivingProvider}". Add its plugin to mailflare.config.json.`;
	return null;
}
