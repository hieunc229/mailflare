import { PLUGIN_ORGANIZATION } from "./list-utils";
import type { PluginIndexEntry, PluginLibrary } from "./plugin-index-types";
import { parsePluginIndex } from "./plugin-index-utils";
import { createPluginStorage } from "./storage";

/**
 * The published plugin list: one file naming the latest release of every official plugin, so an update check is one
 * request instead of several per plugin. It is also the library of plugins that can be installed. Public data only:
 * nothing about this installation is sent.
 */
export const PLUGIN_INDEX_URL = `https://raw.githubusercontent.com/${PLUGIN_ORGANIZATION}/extensions/main/extensions.json`;

/** The saved copy is used without asking GitHub for this long. */
const FRESH_MS = 60 * 60 * 1000;

/** Null when the list cannot be read; the caller then asks each plugin's repository. */
export async function fetchPluginIndex(fetcher: typeof fetch = fetch): Promise<Map<string, PluginIndexEntry> | null> {
	try {
		const response = await fetcher(PLUGIN_INDEX_URL, { signal: AbortSignal.timeout(8000), headers: { Accept: "application/json", "User-Agent": "mailflare" } });
		return response.ok ? parsePluginIndex(await response.json()) : null;
	} catch {
		return null;
	}
}

// `$core` cannot be a plugin id, so no plugin can read or forge this record.
const store = (env: CloudflareEnv) => createPluginStorage(env, "$core");

type SavedLibrary = { checkedAt: string; plugins: PluginIndexEntry[] };

/**
 * The plugin list for the Admin screen: the copy saved less than an hour ago, else the list from GitHub (saved as the
 * new last good copy), else the last good copy marked stale. Null only when there never was a copy. The saved copy is
 * read as untrusted again.
 */
export async function readPluginLibrary(env: CloudflareEnv, options: { fetcher?: typeof fetch; now?: Date; refresh?: boolean } = {}): Promise<PluginLibrary | null> {
	const now = options.now ?? new Date();
	const saved = (await store(env).get<SavedLibrary>("library", "latest").catch(() => null))?.data ?? null;
	const savedEntries = saved ? parsePluginIndex({ format: 1, plugins: saved.plugins }) : null;
	const age = saved ? now.getTime() - Date.parse(saved.checkedAt) : Infinity;
	if (savedEntries && !options.refresh && age < FRESH_MS) return { entries: savedEntries, checkedAt: saved!.checkedAt, stale: false };
	const fresh = await fetchPluginIndex(options.fetcher);
	if (fresh) {
		const checkedAt = now.toISOString();
		await store(env).put("library", "latest", { checkedAt, plugins: [...fresh.values()] } satisfies SavedLibrary).catch((error) => console.error("Saving the plugin list failed", error));
		return { entries: fresh, checkedAt, stale: false };
	}
	return savedEntries ? { entries: savedEntries, checkedAt: saved!.checkedAt, stale: true } : null;
}
