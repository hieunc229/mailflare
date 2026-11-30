import type { Capability, PluginContext, PluginDefinition } from "@mailflare/plugin-sdk";

type Services = Required<Omit<PluginContext, "pluginId" | "log">>;

/** One lazy factory per `ctx` member; a factory runs only when the plugin declared the capability. */
export type ServiceFactories = { [K in keyof Services]: (plugin: PluginDefinition) => Services[K] };

const MEMBERS: Record<keyof Services, Capability> = {
	storage: "storage",
	db: "tables",
	settings: "settings",
	env: "env",
	http: "http",
	messages: "messages:read",
	domains: "domains:read",
	suppressions: "suppressions",
	license: "license:read",
	realtime: "realtime",
	queue: "queue",
};

/** Builds `ctx`: an undeclared capability is absent, not an error at call time. */
export function createPluginContext(plugin: PluginDefinition, factories: ServiceFactories): PluginContext {
	const context: PluginContext = {
		pluginId: plugin.id,
		log: (message, detail) => console.log(`[plugin:${plugin.id}] ${message}`, ...(detail === undefined ? [] : [detail])),
	};
	for (const [member, capability] of Object.entries(MEMBERS) as [keyof Services, Capability][]) {
		if (!plugin.capabilities.includes(capability)) continue;
		let value: unknown;
		Object.defineProperty(context, member, { enumerable: true, get: () => (value ??= factories[member](plugin)) });
	}
	return Object.freeze(context);
}

const STRING_OR_COMMENT = /'(?:''|[^'])*'|--[^\n]*|\/\*[\s\S]*?\*\//g;

/**
 * Throws unless the statement is a single read or write on the allowed tables. This keeps honest plugins on
 * their own data; it is not a sandbox (in-process plugins are trusted code).
 */
export function assertOwnTables(sql: string, allowed: readonly string[]): void {
	const text = sql.replace(STRING_OR_COMMENT, " ").trim().replace(/;$/, "");
	if (text.includes(";")) throw new Error("Only one statement is allowed");
	if (!/^(select|insert|update|delete)\b/i.test(text)) throw new Error("Only SELECT, INSERT, UPDATE and DELETE are allowed");
	if (/["`[\]]/.test(text)) throw new Error("Quoted identifiers are not allowed");
	// `FROM a, b` hides the second table from the check below.
	if (/\bfrom\s+[\w.]+(\s+(as\s+)?\w+)?\s*,/i.test(text)) throw new Error("Comma joins are not allowed");
	const references = [...text.matchAll(/\b(?:from|join|into|update)\s+(?!set\b|\()([\w.]+)/gi)].map((match) => match[1].toLowerCase());
	if (!references.length) throw new Error("No table found in statement");
	for (const table of references) {
		if (!allowed.includes(table)) throw new Error(`Table "${table}" does not belong to this plugin`);
	}
}

/** `host` is allowed exactly, or as a subdomain of a `*.` entry. */
export function isAllowedHost(host: string, allowed: readonly string[]): boolean {
	const name = host.toLowerCase();
	return allowed.some((entry) => (entry.startsWith("*.") ? name.endsWith(entry.slice(1).toLowerCase()) : name === entry.toLowerCase()));
}

/** A fetch limited to HTTPS requests to the allowed hosts, redirects included (they are not followed). */
export function restrictedFetch(allowed: readonly string[], fetcher: typeof fetch) {
	return async (input: string, init?: RequestInit) => {
		const url = new URL(input);
		if (url.protocol !== "https:" || !isAllowedHost(url.hostname, allowed)) throw new Error(`Host ${url.hostname} is not allowed for this plugin`);
		return fetcher(url.toString(), { ...init, redirect: "manual" });
	};
}
