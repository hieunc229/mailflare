import { dialectOf, quoteIdentifier } from "@/db/introspect";
import { isMissingTableError } from "@/lib/database-errors";
import type { CatalogPlugin } from "./list-types";

/** Why "Remove data" is refused for an app right now, or null. `built` and `on` say what this installation runs. */
export function cleanupRefusal(entry: CatalogPlugin, available: CatalogPlugin[], state: { built: (id: string) => boolean; on: (id: string) => boolean }): string | null {
	if (entry.cleanupBlocked) return entry.cleanupBlocked;
	if (state.built(entry.id) && state.on(entry.id)) return `Turn ${entry.name} off first`;
	const dependent = available.find((other) => other.requires.includes(entry.id) && state.built(other.id) && state.on(other.id));
	if (dependent) return `${dependent.name} needs ${entry.name}; turn ${dependent.name} off first`;
	return null;
}

/** Drops tables whose children are not dropped yet, again and again, until none is left or nothing more can go. */
export async function dropOwnedTables(db: D1Database, tables: string[]): Promise<{ dropped: string[]; failed: Map<string, unknown> }> {
	const quote = (name: string) => quoteIdentifier(dialectOf(db), name);
	let remaining = [...tables];
	const dropped: string[] = [];
	let failed = new Map<string, unknown>();
	for (let pass = 0; pass < tables.length + 1 && remaining.length; pass += 1) {
		failed = new Map();
		for (const table of remaining) {
			try {
				await db.prepare(`DROP TABLE IF EXISTS ${quote(table)}`).run();
				dropped.push(table);
			} catch (error) {
				failed.set(table, error);
			}
		}
		if (failed.size === remaining.length) break;
		remaining = [...failed.keys()];
	}
	return { dropped, failed };
}

const CHUNK_ROWS = 500;

/**
 * Deletes every row of the tables, a chunk at a time (D1 and PostgreSQL bound a statement's work), and keeps the tables.
 * A table whose delete is refused (a foreign key from a table not yet emptied) is tried again after the others, until
 * nothing more can go. `budget` caps the number of statements so one request stays within a Worker's limits; rows left
 * when it runs out are reported, and running it again continues.
 */
export async function emptyOwnedTables(db: D1Database, tables: string[], budget = 600): Promise<{ emptied: string[]; remaining: string[]; failed: Map<string, unknown> }> {
	const dialect = dialectOf(db);
	const quote = (name: string) => quoteIdentifier(dialect, name);
	const chunkSql = (table: string) =>
		dialect === "mysql" ? `DELETE FROM ${quote(table)} LIMIT ${CHUNK_ROWS}`
		: dialect === "postgres" ? `DELETE FROM ${quote(table)} WHERE ctid IN (SELECT ctid FROM ${quote(table)} LIMIT ${CHUNK_ROWS})`
		: `DELETE FROM ${quote(table)} WHERE rowid IN (SELECT rowid FROM ${quote(table)} LIMIT ${CHUNK_ROWS})`;
	let pending = [...tables];
	const emptied: string[] = [];
	let failed = new Map<string, unknown>();
	let statements = 0;
	while (pending.length && statements < budget) {
		failed = new Map();
		const left: string[] = [];
		let progress = false;
		for (const table of pending) {
			try {
				for (;;) {
					if (statements >= budget) throw new BudgetExhausted();
					statements += 1;
					if (!(await db.prepare(chunkSql(table)).run()).meta.changes) break;
				}
				emptied.push(table);
				progress = true;
			} catch (error) {
				if (!(error instanceof BudgetExhausted) && isMissingTableError(error)) {
					emptied.push(table);
					progress = true;
				} else {
					if (!(error instanceof BudgetExhausted)) failed.set(table, error);
					left.push(table);
				}
			}
		}
		pending = left;
		if (!progress) break;
	}
	return { emptied, remaining: pending, failed };
}

class BudgetExhausted extends Error {}

/** PostgreSQL keeps trigger functions after their tables are gone. */
export async function dropOwnedFunctions(db: D1Database, names: string[]): Promise<void> {
	if (dialectOf(db) !== "postgres") return;
	for (const name of names) await db.prepare(`DROP FUNCTION IF EXISTS ${quoteIdentifier("postgres", name)}()`).run().catch(() => undefined);
}

/** Forgets that a plugin's migrations ran, so switching it on again recreates its tables. */
export async function forgetPluginMigrations(db: D1Database, pluginId: string): Promise<void> {
	try {
		await db.prepare("DELETE FROM plugin_migrations WHERE plugin_id = ?").bind(pluginId).run();
	} catch (error) {
		if (!isMissingTableError(error)) throw error;
	}
}

/**
 * Rows an app keeps in tables the system owns (the DAV change log and collections), which "Remove data" clears with
 * the app's own tables. After it, a phone that was syncing starts again from an empty collection with a new epoch.
 */
export const SHARED_SYNC_ROWS: Record<string, { collectionPrefix: string; kind: "calendar" | "addressbook" }> = {
	"app-calendar": { collectionPrefix: "cal:", kind: "calendar" },
	"app-contacts": { collectionPrefix: "card:", kind: "addressbook" },
};
