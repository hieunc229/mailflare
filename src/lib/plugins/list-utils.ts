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

/** Whether a plugin is on when nobody has switched it. */
export function enabledByDefault(plugin: Pick<CatalogPlugin, "kind" | "defaultEnabled"> | undefined): boolean {
	return plugin?.defaultEnabled !== false;
}

/** Why a plugin cannot be removed, or null. */
export function removalBlocker(id: string, available: CatalogPlugin[], usage: Map<string, PluginUsage>, wanted: string[]): string | null {
	const plugin = available.find((candidate) => candidate.id === id);
	if (!plugin) return "This plugin is not in the catalog";
	if (plugin.required) return `${plugin.name} is required by Mailflare`;
	const dependent = available.find((other) => other.id !== id && wanted.includes(other.id) && other.requires.includes(id));
	if (dependent) return `${dependent.name} needs this plugin`;
	if (plugin.kind === "app" && !available.some((other) => other.kind === "app" && other.id !== id && wanted.includes(other.id))) return "At least one app must stay";
	const used = usage.get(id);
	return plugin.kind !== "feature" && used?.used ? used.reason : null;
}

/** The next content of `mailflare.plugins.json`. The admin's `include` list and the pinned releases are carried over untouched. */
export function nextListFile(current: PluginListFile | null, available: CatalogPlugin[], wanted: string[]): PluginListFile {
	return { include: current?.include ?? [], ...(current?.plugins && Object.keys(current.plugins).length ? { plugins: current.plugins } : {}), app: { known: available.map((plugin) => plugin.id).sort(), plugins: [...wanted].sort() } };
}

export function serializeListFile(list: PluginListFile): string {
	return `${JSON.stringify(list, null, "\t")}\n`;
}
