import type { CatalogPlugin } from "@/lib/plugins/list-types";
import type { PluginState } from "@/lib/plugins/types";

type Catalog = Pick<CatalogPlugin, "id" | "kind" | "requires" | "app">[];

/**
 * Whether an app can be used at all on this installation: it is in the build, an admin has not switched it off, and every app it requires is available too.
 */
export function isAppOn(catalog: Catalog, built: ReadonlySet<string>, states: ReadonlyMap<string, Pick<PluginState, "enabled">>, id: string, seen: string[] = []): boolean {
	const entry = catalog.find((candidate) => candidate.id === id);
	if (!entry || entry.kind !== "app" || !built.has(id) || seen.includes(id)) return false;
	if (!(states.get(id)?.enabled ?? true)) return false;
	return entry.requires.every((needed) => isAppOn(catalog, built, states, needed, [...seen, id]));
}

export type MenuApp = { id: string; href: string; labelKey: string; icon: string; menu: boolean; order: number };

/** The apps this account sees: available ones its account switches allow, in menu order. */
export function visibleApps(catalog: Catalog, built: ReadonlySet<string>, states: ReadonlyMap<string, Pick<PluginState, "enabled">>, account: Partial<Record<"calendarEnabled" | "driveEnabled", boolean | null | undefined>>): MenuApp[] {
	return catalog
		.flatMap((entry) => (entry.app && isAppOn(catalog, built, states, entry.id) && (!entry.app.account || account[entry.app.account] !== false) ? [{ id: entry.id, href: entry.app.href, labelKey: entry.app.labelKey, icon: entry.app.icon ?? "/icon-96.png", menu: !!entry.app.menu, order: entry.app.order }] : []))
		.sort((a, b) => a.order - b.order);
}
