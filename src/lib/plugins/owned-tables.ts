import type { DatabaseDialect } from "@/db/dialect";
import { dialectOf, quoteIdentifier } from "@/db/introspect";
import { isMissingTableError } from "@/lib/database-errors";
import catalogJson from "@/plugins/catalog.json";
import type { PluginCatalog } from "./list-types";
import { enabledByDefault } from "./list-utils";

const catalog = catalogJson as unknown as PluginCatalog;
const defaults = new Map(catalog.available.map((plugin) => [plugin.id, enabledByDefault(plugin)]));

/** Tables that belong to an app (its `mailflare.tables`), whether or not the app is in this build or its tables still exist. */
export function appOwnedTables(): Set<string> {
	return new Set(catalog.available.flatMap((plugin) => plugin.tables ?? []));
}

/** Name of the app that owns a table, or null for a core table. */
export function ownerOfTable(table: string): string | null {
	return catalog.available.find((plugin) => plugin.tables?.includes(table))?.id ?? null;
}

/**
 * Ids (of `ids`, default every plugin) that are switched off: the saved choice, else the default. Reads the table
 * itself so it works from migrations and backups; a database without it means every plugin has its default.
 */
export async function switchedOffPlugins(db: D1Database, dialect: DatabaseDialect = dialectOf(db), ids: string[] = catalog.available.map((plugin) => plugin.id)): Promise<Set<string>> {
	let saved = new Map<string, boolean>();
	try {
		const result = await db.prepare(`SELECT plugin_id, enabled FROM ${quoteIdentifier(dialect, "plugin_states")}`).all<{ plugin_id: string; enabled: unknown }>();
		saved = new Map(result.results.map((row) => [row.plugin_id, !(row.enabled === 0 || row.enabled === false || row.enabled === "0" || row.enabled === "f")]));
	} catch (error) {
		if (!isMissingTableError(error)) throw error;
	}
	return new Set(ids.filter((id) => !(saved.get(id) ?? defaults.get(id) ?? true)));
}

/**
 * Owned tables of apps that are switched off. Such a table may be gone on purpose ("Remove data"), so a backup writes
 * it as empty and a restore skips it; a missing table of an app that is on still means migrations are pending.
 */
export async function ownedTablesOfSwitchedOffApps(db: D1Database): Promise<Set<string>> {
	const off = await switchedOffPlugins(db);
	return new Set(catalog.available.filter((plugin) => off.has(plugin.id)).flatMap((plugin) => plugin.tables ?? []));
}
