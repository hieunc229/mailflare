import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { dialectOf, quoteIdentifier } from "@/db/introspect";
import { pluginRecords } from "@/db/schema";
import { isMissingTableError } from "@/lib/database-errors";
import { auditPluginChange, PluginChangeError } from "./admin";
import { cleanupRefusal, dropOwnedFunctions, dropOwnedTables, emptyOwnedTables, forgetPluginMigrations } from "./data-utils";
import { clearSharedSyncRows } from "./shared-sync";
import { findPlugin } from "./host";
import type { CatalogPlugin } from "./list-types";
import { getPluginStates, isEnabledIn } from "./state";
import { catalog } from "./sync";

/*
 * What an app keeps in the database, and removing it. An app lists the tables it owns (`mailflare.tables`); this is the
 * admin's "Remove data". The data stays when an app is switched off or removed unless the admin asks for this, so a
 * reinstall finds it again; after this the app's baseline migration creates empty tables on the next switch-on.
 */

export type PluginDataTable = { table: string; exists: boolean; rows: number };
export type PluginDataSummary = {
	pluginId: string;
	tables: PluginDataTable[];
	/** Why "Remove data" is not possible right now, or null. */
	blockedBy: string | null;
};

const entryOf = (id: string): CatalogPlugin | undefined => catalog.available.find((plugin) => plugin.id === id);

/** Why "Remove data" is refused right now, or null. A plugin that is not built cannot run, so it counts as off. */
export async function dataCleanupBlocker(env: CloudflareEnv, entry: CatalogPlugin): Promise<string | null> {
	const states = await getPluginStates(env);
	return cleanupRefusal(entry, catalog.available, { built: (id) => !!findPlugin(id), on: (id) => isEnabledIn(states, id) });
}

async function countRows(db: D1Database, table: string): Promise<number | null> {
	try {
		const row = await db.prepare(`SELECT COUNT(*) AS c FROM ${quoteIdentifier(dialectOf(db), table)}`).first<{ c: number | string; C?: number | string }>();
		return Number(row?.c ?? row?.C ?? 0);
	} catch (error) {
		if (isMissingTableError(error)) return null;
		throw error;
	}
}

/** The owned tables of an app with their row counts, and whether "Remove data" is allowed now. */
export async function describePluginData(env: CloudflareEnv, id: string): Promise<PluginDataSummary> {
	const entry = entryOf(id);
	if (!entry?.tables?.length) throw new PluginChangeError("This plugin keeps no data of its own", 404);
	const tables: PluginDataTable[] = [];
	for (const table of entry.tables) {
		const rows = await countRows(env.DB, table);
		tables.push({ table, exists: rows !== null, rows: rows ?? 0 });
	}
	return { pluginId: id, tables, blockedBy: await dataCleanupBlocker(env, entry) };
}

/**
 * Removes an app's tables, its migration records and its plugin records. Only while the app is off and nothing that
 * needs it is on. Refuses for an app whose data other code still reads (`cleanupBlocked`).
 */
/** Email: every row goes, the tables stay (core and Calendar keep foreign keys into them), so nothing outside the app can hit a missing table. */
async function emptyAppData(env: CloudflareEnv, actor: { userId: string; surface: string }, id: string, entry: CatalogPlugin, before: PluginDataSummary): Promise<PluginDataSummary & { dropped: string[] }> {
	const { emptied, remaining, failed } = await emptyOwnedTables(env.DB, entry.tables ?? []);
	await getDb(env).delete(pluginRecords).where(eq(pluginRecords.pluginId, id));
	await clearSharedSyncRows(env, id);
	await auditPluginChange(env, actor.userId, "cleanup", { pluginId: id, surface: actor.surface, emptied, remaining, failed: [...failed.keys()] });
	if (failed.size) {
		const first = [...failed.entries()][0];
		throw new PluginChangeError(`Could not empty ${[...failed.keys()].join(", ")}: ${first[1] instanceof Error ? first[1].message : "database error"}. The rest was removed; try again after fixing this.`, 409);
	}
	if (remaining.length) throw new PluginChangeError(`Not finished: ${remaining.join(", ")} still hold rows. Run "Remove data" again to continue.`, 409);
	return { ...before, tables: before.tables.map((table) => ({ ...table, rows: 0 })), dropped: [] };
}

export async function cleanupPluginData(env: CloudflareEnv, actor: { userId: string; surface: string }, id: string): Promise<PluginDataSummary & { dropped: string[] }> {
	const entry = entryOf(id);
	if (!entry?.tables?.length) throw new PluginChangeError("This plugin keeps no data of its own", 404);
	const blocked = await dataCleanupBlocker(env, entry);
	if (blocked) throw new PluginChangeError(blocked, 409);
	const db = env.DB;
	const before = await describePluginData(env, id);
	// Things stored outside the tables go first; a failure here leaves every table in place.
	for (const task of findPlugin(id)?.registers?.["data.cleanup"] ?? []) {
		try {
			await task.run({ env });
		} catch (error) {
			throw new PluginChangeError(`Could not remove the stored files (${task.id}): ${error instanceof Error ? error.message : "unknown error"}. Nothing was dropped; try again.`, 409);
		}
	}
	if (entry.dataRemoval === "empty") return emptyAppData(env, actor, id, entry, before);
	const { dropped, failed } = await dropOwnedTables(db, entry.tables);
	await dropOwnedFunctions(db, entry.functions ?? []);
	// With any table gone the baseline has to run again (it repairs a half-removed set).
	if (dropped.length) {
		await forgetPluginMigrations(db, id);
		await getDb(env).delete(pluginRecords).where(eq(pluginRecords.pluginId, id));
	}
	if (dropped.length) await clearSharedSyncRows(env, id);
	await auditPluginChange(env, actor.userId, "cleanup", { pluginId: id, surface: actor.surface, dropped, failed: [...failed.keys()] });
	if (failed.size) {
		const first = [...failed.entries()][0];
		throw new PluginChangeError(`Could not remove ${[...failed.keys()].join(", ")}: ${first[1] instanceof Error ? first[1].message : "database error"}. The rest was removed; try again after fixing this.`, 409);
	}
	return { ...before, tables: before.tables.map((table) => ({ ...table, exists: false, rows: 0 })), dropped };
}
