import type { CatalogPlugin, PluginListFile, PluginUsage } from "./list-types";

/**
 * Which plugins the next build should have: those in use, plus explicit installs, minus explicit removals, plus
 * whatever they require. A connector in use is kept whatever was chosen.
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
		const kept = !!used?.used && (plugin.kind !== "feature" || choice !== "remove");
		if (kept || choice === "install") add(plugin.id);
	}
	return available.map((plugin) => plugin.id).filter((id) => wanted.has(id));
}

/** Why a plugin cannot be removed, or null. */
export function removalBlocker(id: string, available: CatalogPlugin[], usage: Map<string, PluginUsage>, wanted: string[]): string | null {
	const plugin = available.find((candidate) => candidate.id === id);
	if (!plugin) return "This plugin is not in the catalog";
	const dependent = available.find((other) => other.id !== id && wanted.includes(other.id) && other.requires.includes(id));
	if (dependent) return `${dependent.name} needs this plugin`;
	const used = usage.get(id);
	return plugin.kind !== "feature" && used?.used ? used.reason : null;
}

/** The next content of `mailflare.plugins.json`. The admin's `include` list is carried over untouched. */
export function nextListFile(current: PluginListFile | null, available: CatalogPlugin[], wanted: string[]): PluginListFile {
	return { include: current?.include ?? [], app: { known: available.map((plugin) => plugin.id).sort(), plugins: [...wanted].sort() } };
}

export function serializeListFile(list: PluginListFile): string {
	return `${JSON.stringify(list, null, "\t")}\n`;
}
