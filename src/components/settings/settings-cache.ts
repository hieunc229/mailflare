/**
 * Data the settings pages have loaded, kept while the settings modal is open so a page opened again shows it at once
 * (and refreshes in the background). The modal empties it when it closes.
 */
const store = new Map<string, unknown>();

export function readSettingsCache<T>(key: string): T | undefined {
	return store.get(key) as T | undefined;
}

export function writeSettingsCache(key: string, value: unknown) {
	store.set(key, value);
}

export function clearSettingsCache() {
	store.clear();
}
