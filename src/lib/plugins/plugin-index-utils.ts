import { dependencyMap } from "../../../scripts/resolve-plugins-utils.mjs";
import type { CatalogPlugin } from "./list-types";
import type { PluginIndexApp, PluginIndexEntry } from "./plugin-index-types";
import { versionOfTag } from "./releases-utils";

const KINDS: CatalogPlugin["kind"][] = ["app", "feature", "database", "sending", "receiving", "provider"];
const ID = /^[a-z0-9][a-z0-9-]*$/;
const ADDRESS = /^[\w\-./[\]]{1,100}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** A string with control characters taken out and cut to `max`, or null when it is not a string. */
const text = (value: unknown, max = 300): string | null => (typeof value === "string" ? value.replace(CONTROL, "").slice(0, max) : null);
const list = (value: unknown, accept: (item: string) => boolean, max: number): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && accept(item)).slice(0, max) : []);

function appClaims(value: unknown): PluginIndexApp | null {
	const app = value as { href?: unknown; pages?: unknown; routes?: unknown } | null;
	if (!app || typeof app.href !== "string" || !ADDRESS.test(app.href)) return null;
	return { href: app.href, pages: list(app.pages, (item) => ADDRESS.test(item), 50), routes: list(app.routes, (item) => ADDRESS.test(item), 50) };
}

/**
 * The entries of a plugin list by id, or null when this is not a list this version reads. Unusable entries are left
 * out. The list is data from the internet: texts are cut and cleaned, an icon must be https, ids must look like ids.
 */
export function parsePluginIndex(data: unknown): Map<string, PluginIndexEntry> | null {
	const source = data as { format?: unknown; plugins?: unknown } | null;
	if (!source || source.format !== 1 || !Array.isArray(source.plugins)) return null;
	const entries = new Map<string, PluginIndexEntry>();
	for (const item of source.plugins as Record<string, unknown>[]) {
		const id = text(item?.id, 60);
		const repository = text(item?.repository, 120);
		const version = versionOfTag(text(item?.version, 40) ?? "");
		if (!id || !ID.test(id) || !repository || !/^[\w.-]+\/[\w.-]+$/.test(repository) || !version) continue;
		const kind = KINDS.find((candidate) => candidate === item.kind) ?? "feature";
		const icon = text(item.icon, 300);
		try {
			entries.set(id, {
				id,
				name: text(item.name, 80) || id,
				kind,
				description: text(item.description, 300) ?? "",
				author: text(item.author, 80),
				icon: icon?.startsWith("https://") ? icon : null,
				repository,
				version,
				publishedAt: text(item.publishedAt, 40),
				notes: text(item.notes, 4000) ?? "",
				mailflare: text(item.mailflare, 60),
				sdk: text(item.sdk, 60),
				requires: dependencyMap(item.requires),
				oldNames: list(item.oldNames, (name) => ID.test(name) && name !== id, 20),
				app: kind === "app" ? appClaims(item.app) : null,
			});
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

/**
 * What the list offers for an installed plugin: the entry of the same id, or the plugin that names this id in its
 * `oldNames` (a rename). A rename is only offered for a plugin of the main organization, so someone else's plugin
 * that happens to use an old official id is never replaced. An id that is itself in the list is never an old name.
 */
export function libraryMatch(index: Map<string, PluginIndexEntry> | null, plugin: { id: string; repository?: string | null }, organization: string): { entry: PluginIndexEntry; renamed: boolean } | null {
	const same = indexEntry(index, plugin);
	if (same) return { entry: same, renamed: false };
	if (!index || index.has(plugin.id)) return null;
	if (plugin.repository && plugin.repository.split("/")[0].toLowerCase() !== organization.toLowerCase()) return null;
	const successor = [...index.values()].find((entry) => entry.oldNames.includes(plugin.id));
	return successor ? { entry: successor, renamed: true } : null;
}
