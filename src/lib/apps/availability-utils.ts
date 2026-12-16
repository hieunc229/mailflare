import type { CatalogPlugin } from "@/lib/plugins/list-types";
import type { PluginState } from "@/lib/plugins/types";

type Catalog = Pick<CatalogPlugin, "id" | "kind" | "requires" | "app" | "name">[];

/**
 * What the menu reads as the app's name: its translation key, else its plain name. A translator returns an unknown key
 * as it is, so every place that reads `labelKey` shows a plain name correctly.
 */
export function appLabelKey(entry: Pick<CatalogPlugin, "name" | "app">): string {
	return entry.app?.labelKey ?? entry.name;
}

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
		.flatMap((entry) => (entry.app && isAppOn(catalog, built, states, entry.id) && (!entry.app.account || account[entry.app.account] !== false) ? [{ id: entry.id, href: entry.app.href, labelKey: appLabelKey(entry), icon: entry.app.icon ?? "/icon-96.png", menu: !!entry.app.menu, order: entry.app.order ?? 100 }] : []))
		.sort((a, b) => a.order - b.order);
}
