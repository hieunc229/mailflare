import type { CatalogPlugin, PluginListFile, PluginUsage } from "./list-types";

const CONNECTOR_KINDS: CatalogPlugin["kind"][] = ["database", "sending", "receiving", "provider"];

/**
 * What the background job may add to the list: connectors that are in use (database, storage, mail providers) and what
 * they require. Never an app or a feature: those are the admin's choice, so a job running on an old build can never
 * bring back something the admin removed.
 */
export function usedConnectors(available: CatalogPlugin[], usage: Map<string, PluginUsage>): string[] {
	const byId = new Map(available.map((plugin) => [plugin.id, plugin]));
	const wanted = new Set<string>();
	const add = (id: string) => {
		const plugin = byId.get(id);
		if (!plugin || wanted.has(id)) return;
		wanted.add(id);
		plugin.requires.forEach(add);
	};
	for (const plugin of available) if (CONNECTOR_KINDS.includes(plugin.kind) && usage.get(plugin.id)?.used) add(plugin.id);
	return available.map((plugin) => plugin.id).filter((id) => wanted.has(id));
}

/** Why a plugin cannot be removed, or null. */
export function removalBlocker(id: string, available: CatalogPlugin[], usage: Map<string, PluginUsage>, wanted: string[]): string | null {
	const plugin = available.find((candidate) => candidate.id === id);
	if (!plugin) return "This plugin is not in the catalog";
	if (plugin.required) return `${plugin.name} is required by Mailflare`;
	const dependent = available.find((other) => other.id !== id && wanted.includes(other.id) && other.requires.includes(id));
	if (dependent) return `${dependent.name} needs this plugin`;
	if (plugin.app?.menu && !available.some((other) => other.app?.menu && other.id !== id && wanted.includes(other.id))) return "At least one app must stay";
	const used = usage.get(id);
	return plugin.kind !== "feature" && used?.used ? used.reason : null;
}

/** The main organization, for a catalog written before it carried one. Same as `PLUGIN_ORGANIZATION` in scripts/resolve-plugins-utils.mjs. */
export const PLUGIN_ORGANIZATION = "coworkinc";

/**
 * Plugins that changed their id before plugins declared `mailflare.oldNames`. Same as `RENAMED_PLUGINS` in
 * scripts/resolve-plugins-utils.mjs. Later renames come from the plugin itself: see `renameMap`.
 */
export const RENAMED_PLUGINS: Record<string, string> = { tracking: "email-tracking" };

/** Old id to current id: the built-in `RENAMED_PLUGINS` plus every plugin's own `oldNames`. */
export function renameMap(available: Pick<CatalogPlugin, "id" | "oldNames">[]): Record<string, string> {
	return { ...RENAMED_PLUGINS, ...Object.fromEntries(available.flatMap((plugin) => (plugin.oldNames ?? []).map((name): [string, string] => [name, plugin.id]))) };
}

/**
 * Plugins whose id is written into Mailflare's own files (`appRoute("app-email", ...)`, `appGate(...)`), so their id
 * cannot change; their display name can.
 */
export const FIXED_ID_PLUGINS = ["app-booking", "app-calendar", "app-calls", "app-contacts", "app-drive", "app-email", "app-launcher", "calls-cloudflare", "email-client", "email-notes"];

/** The plugin id of a `plugins` key: `<id>`, or `<owner>/<name>` without the repository's conventional prefix. */
export function listKeyId(key: string): string {
	const slash = key.lastIndexOf("/");
	if (slash < 0) return key;
	return key.slice(slash + 1).replace(key.slice(0, slash) === PLUGIN_ORGANIZATION ? /^plugin-/ : /^coworkinc-/, "");
}

/** How the list names a plugin: its id when it lives in the main organization (or nowhere yet), else `owner/id`. */
export function listKey(plugin: Pick<CatalogPlugin, "id" | "repository">, organization: string): string {
	const owner = plugin.repository?.split("/")[0];
	if (!owner || owner === organization) return plugin.id;
	return listKeyId(plugin.repository as string) === plugin.id ? (plugin.repository as string) : plugin.id;
}

/**
 * Reads `mailflare.config.json` for rewriting: `plugins` maps each name to its exact version. The first shape, a list
 * of ids, is read with no versions (`null`), which the next write fills in. Throws on anything else, so a rewrite
 * never loses the admin's own list.
 */
export function parseListText(text: string): Record<string, string | null> {
	const data = JSON.parse(text) as { plugins?: unknown };
	if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("not an object");
	const value = data.plugins;
	if (value === undefined) return {};
	if (Array.isArray(value)) {
		if (value.some((item) => typeof item !== "string")) throw new Error("plugins");
		return Object.fromEntries(value.map((id: string) => [RENAMED_PLUGINS[id] ?? id, null]));
	}
	if (!value || typeof value !== "object" || Object.values(value).some((version) => typeof version !== "string")) throw new Error("plugins");
	// A renamed plugin loses its version (released under the old id), so the next write fills in this build's.
	return Object.fromEntries(Object.entries(value as Record<string, string>).map(([key, version]): [string, string | null] => (RENAMED_PLUGINS[key] ? [RENAMED_PLUGINS[key], null] : [key, version])));
}

/**
 * What the background job may do to the list: add a plugin the build has and uses but the file does not name. Every
 * entry that is there stays as it is (name, owner, version); nothing is ever removed, so what an admin saved is final.
 * A file that names no plugin (the starter set is built then) gets the plugins of this build written into it, which
 * changes nothing the build has. Returns null when there is nothing to add.
 */
export function addMissingPlugins(current: Record<string, string | null> | null, wanted: string[], available: Pick<CatalogPlugin, "id" | "version" | "repository">[], organization: string, included: string[] = []): PluginListFile | null {
	const entries = Object.entries(current ?? {});
	const have = new Set(entries.map(([key]) => listKeyId(key)));
	const ids = entries.length ? wanted : [...new Set([...included, ...wanted])];
	const additions = ids.filter((id) => !have.has(id) && available.some((plugin) => plugin.id === id));
	// Only a first-shape entry (no version yet) or an addition changes the file.
	const unversioned = entries.some(([, version]) => version === null);
	if (!additions.length && !unversioned) return null;
	const plugins: Record<string, string> = {};
	for (const [key, version] of entries) {
		const found = available.find((plugin) => plugin.id === listKeyId(key));
		const resolved = version ?? found?.version;
		if (resolved) plugins[key] = resolved;
	}
	for (const id of additions) {
		const plugin = available.find((candidate) => candidate.id === id) as Pick<CatalogPlugin, "id" | "version" | "repository">;
		plugins[listKey(plugin, organization)] = plugin.version;
	}
	return { plugins: Object.fromEntries(Object.entries(plugins).sort(([a], [b]) => listKeyId(a).localeCompare(listKeyId(b)))) };
}

/** `previous` is the file being replaced: its other settings (such as `entry`) are kept. */
export function serializeListFile(list: PluginListFile, previous?: string): string {
	return `${JSON.stringify({ ...(previous ? JSON.parse(previous) : {}), ...list }, null, "\t")}\n`;
}
