import { dependencyMap } from "../../../scripts/resolve-plugins-utils.mjs";
import type { PluginIndexEntry } from "./plugin-index-types";
import { versionOfTag } from "./releases-utils";

const text = (value: unknown) => (typeof value === "string" ? value : null);

/** The entries of a plugin list by id, or null when this is not a list this version reads. Unusable entries are left out. */
export function parsePluginIndex(data: unknown): Map<string, PluginIndexEntry> | null {
	const list = data as { format?: unknown; plugins?: unknown } | null;
	if (!list || list.format !== 1 || !Array.isArray(list.plugins)) return null;
	const entries = new Map<string, PluginIndexEntry>();
	for (const item of list.plugins as Record<string, unknown>[]) {
		const id = text(item?.id);
		const repository = text(item?.repository);
		const version = versionOfTag(text(item?.version) ?? "");
		if (!id || !repository || !version) continue;
		try {
			entries.set(id, { id, repository, version, publishedAt: text(item.publishedAt), notes: text(item.notes) ?? "", mailflare: text(item.mailflare), sdk: text(item.sdk), requires: dependencyMap(item.requires) });
		} catch {
			continue;
		}
	}
	return entries;
}

/** The entry for an installed plugin: same id and same repository, so someone else's plugin never takes an official version. */
export function indexEntry(index: Map<string, PluginIndexEntry> | null, plugin: { id: string; repository?: string | null }): PluginIndexEntry | null {
	const entry = index?.get(plugin.id);
	return entry && plugin.repository && entry.repository.toLowerCase() === plugin.repository.toLowerCase() ? entry : null;
}
