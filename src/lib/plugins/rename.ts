import { isMissingTableError } from "@/lib/database-errors";
import { catalog } from "./catalog";
import { renameMap } from "./list-utils";

/**
 * A plugin that changed its id (`mailflare.oldNames`) keeps what this installation stored for it: its on/off state
 * (`plugin_states`), its migration ledger (`plugin_migrations`, so its migrations never run twice) and its generic
 * records (`plugin_records`, whose row id starts with the plugin id). All of it moves to the new id.
 *
 * Safe to run any number of times and after an interruption: every step moves only what is still under the old id, and
 * a row the new id already has wins (the old one is dropped). Plain statements, no `UPDATE ... SELECT` from the same
 * table, so it runs the same on SQLite, PostgreSQL and MySQL. Files in the bucket and backups are not keyed by plugin id.
 */

const BATCH = 100;
const MAX_BATCHES = 50;

type Db = Pick<D1Database, "prepare">;

const one = async (db: Db, sql: string, ...params: unknown[]) => (await db.prepare(sql).bind(...params).first()) !== null;
const run = (db: Db, sql: string, ...params: unknown[]) => db.prepare(sql).bind(...params).run();

async function moveState(db: Db, from: string, to: string) {
	if (!(await one(db, "SELECT 1 FROM plugin_states WHERE plugin_id = ? LIMIT 1", from))) return;
	if (await one(db, "SELECT 1 FROM plugin_states WHERE plugin_id = ? LIMIT 1", to)) await run(db, "DELETE FROM plugin_states WHERE plugin_id = ?", from);
	else await run(db, "UPDATE plugin_states SET plugin_id = ? WHERE plugin_id = ?", to, from);
}

async function moveMigrations(db: Db, from: string, to: string) {
	const rows = (await db.prepare("SELECT name FROM plugin_migrations WHERE plugin_id = ?").bind(from).all<{ name: string }>()).results;
	for (const { name } of rows) {
		if (!(await one(db, "SELECT 1 FROM plugin_migrations WHERE plugin_id = ? AND name = ? LIMIT 1", to, name))) await run(db, "UPDATE plugin_migrations SET plugin_id = ? WHERE plugin_id = ? AND name = ?", to, from, name);
	}
	if (rows.length) await run(db, "DELETE FROM plugin_migrations WHERE plugin_id = ?", from);
}

async function moveRecords(db: Db, from: string, to: string) {
	for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
		const rows = (await db.prepare(`SELECT id, collection, record_id FROM plugin_records WHERE plugin_id = ? ORDER BY id LIMIT ${BATCH}`).bind(from).all<{ id: string; collection: string; record_id: string }>()).results;
		if (!rows.length) return;
		for (const row of rows) {
			const id = `${to}/${row.collection}/${row.record_id}`;
			if (await one(db, "SELECT 1 FROM plugin_records WHERE id = ? LIMIT 1", id)) await run(db, "DELETE FROM plugin_records WHERE id = ?", row.id);
			else await run(db, "UPDATE plugin_records SET id = ?, plugin_id = ? WHERE id = ?", id, to, row.id);
		}
	}
}

/** Moves what is stored under `from` to `to`. */
export async function moveStoredPluginId(db: Db, from: string, to: string): Promise<void> {
	if (from === to) return;
	await moveState(db, from, to);
	await moveMigrations(db, from, to);
	await moveRecords(db, from, to);
}

/**
 * For every plugin of this build that has old ids: moves what is stored under them. Called before plugin migrations
 * run, so a renamed plugin's migrations are not run again under its new id. A database without the plugin tables yet
 * has nothing to move.
 */
export async function moveRenamedPlugins(db: Db): Promise<void> {
	const renames = Object.entries(renameMap(catalog.available)).filter(([, id]) => catalog.included.includes(id));
	for (const [from, to] of renames) {
		try {
			await moveStoredPluginId(db, from, to);
		} catch (error) {
			if (!isMissingTableError(error)) throw error;
		}
	}
}
