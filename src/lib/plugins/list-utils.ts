import type { CatalogPlugin, PluginListFile, PluginUsage } from "./list-types";

/**
 * Which plugins the next build should have: those in use, plus explicit installs, minus explicit removals, plus
 * whatever they require. A connector in use is kept whatever was chosen. An app is never dropped because it looks
 * unused: a legacy app stays, and so does one in use, until an admin removes it (APP-PLUGINS.md).
 */
export function wantedPlugins(available: CatalogPlugin[], usage: Map<string, PluginUsage>, choices: Map<string, "install" | "remove">): string[] {
	const byId = new Map(available.map((plugin) => [plugin.id, plugin]));
	const wanted = new Set<string>();
	const add = (id: string) => {
		const plugin = byId.get(id);
		if (!plugin || wanted.has(id)) return;
		wanted.add(id);
		plugin.requires.forEach(add);
	};
	for (const plugin of available) {
		const used = usage.get(plugin.id);
		const choice = choices.get(plugin.id);
		const removable = plugin.kind === "feature" || plugin.kind === "app";
		const kept = (!!used?.used || (plugin.kind === "app" && plugin.legacy)) && (!removable || choice !== "remove");
		if (plugin.required || kept || choice === "install") add(plugin.id);
	}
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

/** Plugins that changed their id. Same as `RENAMED_PLUGINS` in scripts/resolve-plugins-utils.mjs. */
export const RENAMED_PLUGINS: Record<string, string> = { tracking: "email-tracking" };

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
 * The next content of `mailflare.config.json`: the wanted plugins, each keeping the name and version the list
 * already gives it, and otherwise named by `listKey` at the version this build has.
 */
export function nextListFile(current: Record<string, string | null> | null, wanted: string[], available: Pick<CatalogPlugin, "id" | "version" | "repository">[], organization: string): PluginListFile {
	const existing = new Map(Object.entries(current ?? {}).map(([key, version]) => [listKeyId(key), { key, version }]));
	const plugins: Record<string, string> = {};
	for (const id of wanted) {
		const plugin = available.find((candidate) => candidate.id === id);
		const known = existing.get(id);
		const version = known?.version ?? plugin?.version;
		if (!version) continue;
		plugins[known?.key ?? (plugin ? listKey(plugin, organization) : id)] = version;
	}
	return { plugins: Object.fromEntries(Object.entries(plugins).sort(([a], [b]) => listKeyId(a).localeCompare(listKeyId(b)))) };
}

/** The list with one plugin set to `version`, everything else unchanged. */
export function withPluginVersion(current: Record<string, string | null> | null, plugin: Pick<CatalogPlugin, "id" | "version" | "repository">, version: string, available: Pick<CatalogPlugin, "id" | "version" | "repository">[], organization: string): PluginListFile {
	const filled = nextListFile(current, Object.keys(current ?? {}).map(listKeyId), available, organization).plugins;
	const key = Object.keys(filled).find((candidate) => listKeyId(candidate) === plugin.id) ?? listKey(plugin, organization);
	return { plugins: { ...filled, [key]: version } };
}

/** `previous` is the file being replaced: its other settings (such as `entry`) are kept. */
export function serializeListFile(list: PluginListFile, previous?: string): string {
	return `${JSON.stringify({ ...(previous ? JSON.parse(previous) : {}), ...list }, null, "\t")}\n`;
}
