import catalogJson from "@/plugins/catalog.json";
import type { PluginCatalog } from "./list-types";

const catalog = catalogJson as unknown as PluginCatalog;

/** Tables that belong to an app (its `mailflare.tables`), whether or not the app is in this build or its tables still exist. Pure: safe in the browser. */
export function appOwnedTables(): Set<string> {
	return new Set(catalog.available.flatMap((plugin) => plugin.tables ?? []));
}

/** Name of the app that owns a table, or null for a core table. */
export function ownerOfTable(table: string): string | null {
	return catalog.available.find((plugin) => plugin.tables?.includes(table))?.id ?? null;
}
