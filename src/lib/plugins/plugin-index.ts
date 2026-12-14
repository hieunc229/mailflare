import { PLUGIN_ORGANIZATION } from "./list-utils";
import type { PluginIndexEntry } from "./plugin-index-types";
import { parsePluginIndex } from "./plugin-index-utils";

/**
 * The published plugin list: one file naming the latest release of every official plugin, so an update check is one
 * request instead of several per plugin. Public data only: nothing about this installation is sent.
 */
export const PLUGIN_INDEX_URL = `https://raw.githubusercontent.com/${PLUGIN_ORGANIZATION}/plugins/main/plugins.json`;

/** Null when the list cannot be read; the caller then asks each plugin's repository. */
export async function fetchPluginIndex(fetcher: typeof fetch = fetch): Promise<Map<string, PluginIndexEntry> | null> {
	try {
		const response = await fetcher(PLUGIN_INDEX_URL, { signal: AbortSignal.timeout(8000), headers: { Accept: "application/json", "User-Agent": "mailflare" } });
		return response.ok ? parsePluginIndex(await response.json()) : null;
	} catch {
		return null;
	}
}
