import { catalog } from "./catalog";
import { renameMap } from "./list-utils";

/** Old id to current id, over the plugins of this build. */
const aliases = renameMap(catalog.available);

/**
 * The current id of a plugin, given an id core or an older plugin has written down. A plugin lists every former id in
 * `mailflare.oldNames`, so `resolveAlias("app-email")` answers the new id after that app is renamed, and an id that is
 * not an old name comes back as it is. This is why no plugin id is fixed: core never needs to be edited for a rename.
 */
export function resolveAlias(id: string): string {
	return aliases[id] ?? id;
}

/** Every id a plugin has answered to, oldest names first and its current id last. For data that callers keyed by an id they wrote down. */
export function idsOf(id: string): string[] {
	const current = resolveAlias(id);
	return [...Object.entries(aliases).filter(([, to]) => to === current).map(([old]) => old), current];
}
