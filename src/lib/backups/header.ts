import { dialectOf, quoteIdentifier } from "@/db/introspect";
import { isMissingColumnError, isMissingTableError } from "@/lib/database-errors";
import catalogJson from "@/plugins/catalog.json";
import type { PluginCatalog } from "@/lib/plugins/list-types";
import { switchedOffPlugins } from "@/lib/plugins/owned-tables";
import type { BackupFileKeys, BackupHeader } from "./types";

const catalog = catalogJson as unknown as PluginCatalog;

/** File keys kept per app; a longer list is cut and marked, with the real count beside it. */
export const BACKUP_FILE_KEY_LIMIT = 20000;

/** Mailflare's version and every plugin's id, version, on/off state and newest applied migration. */
export async function buildBackupHeader(db: D1Database): Promise<BackupHeader> {
	const dialect = dialectOf(db);
	const off = await switchedOffPlugins(db, dialect);
	const newest = new Map<string, string>();
	try {
		const rows = (await db.prepare(`SELECT plugin_id, name FROM ${quoteIdentifier(dialect, "plugin_migrations")}`).all<{ plugin_id: string; name: string }>()).results;
		for (const row of rows) if (row.name > (newest.get(row.plugin_id) ?? "")) newest.set(row.plugin_id, row.name);
	} catch (error) {
		if (!isMissingTableError(error)) throw error;
	}
	return {
		mailflare: catalog.coreVersion,
		plugins: catalog.available.map((plugin) => ({ id: plugin.id, version: plugin.version, enabled: !off.has(plugin.id), migration: newest.get(plugin.id) ?? null })),
	};
}

/** The object-storage keys each app's rows point at, from the columns its manifest names (`mailflare.files`). */
export async function collectBackupFileKeys(db: D1Database, existing: Set<string>, limit = BACKUP_FILE_KEY_LIMIT): Promise<Record<string, BackupFileKeys>> {
	const dialect = dialectOf(db);
	const result: Record<string, BackupFileKeys> = {};
	for (const plugin of catalog.available) {
		if (!plugin.files?.length) continue;
		const keys = new Set<string>();
		let count = 0;
		for (const file of plugin.files) {
			if (!existing.has(file.table)) continue;
			const table = quoteIdentifier(dialect, file.table);
			const column = quoteIdentifier(dialect, file.column);
			try {
				const rows = (await db.prepare(`SELECT DISTINCT ${column} AS k FROM ${table} WHERE ${column} IS NOT NULL LIMIT ${limit + 1}`).all<{ k: string }>()).results;
				for (const row of rows) if (typeof row.k === "string" && row.k) keys.add(row.k);
				count += rows.length > limit ? Number((await db.prepare(`SELECT COUNT(DISTINCT ${column}) AS n FROM ${table} WHERE ${column} IS NOT NULL`).first<{ n: number }>())?.n ?? rows.length) : rows.length;
			} catch (error) {
				if (!isMissingTableError(error) && !isMissingColumnError(error)) throw error;
			}
		}
		if (count) result[plugin.id] = { count, keys: [...keys].slice(0, limit), truncated: count > limit };
	}
	return result;
}
