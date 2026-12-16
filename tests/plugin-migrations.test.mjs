import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import Database from "better-sqlite3";
import { build } from "esbuild";
import { generateAll, readApps, splitStatements } from "../scripts/generate-app-baselines.mjs";
import { orderByDependencies, schemaTableNames, validateOwnedTables } from "../scripts/resolve-plugins-utils.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = mkdtempSync(join(root, "tests", ".tmp-plugin-migrations-"));
after(() => rmSync(outDir, { recursive: true, force: true }));

// `generated` (every plugin of the build) is replaced by an empty list: only the migration code is under test.
await build({
	stdin: {
		contents: `
			export * from "./src/lib/plugins/migrations";
			export * from "./src/lib/plugins/data-utils";
			export { appOwnedTables, ownerOfTable } from "./src/lib/plugins/owned-tables";
		`,
		resolveDir: root,
		loader: "ts",
	},
	outfile: join(outDir, "entry.mjs"),
	bundle: true,
	platform: "node",
	format: "esm",
	target: "node22",
	logLevel: "silent",
	alias: { "@": join(root, "src") },
	plugins: [{ name: "stub-generated", setup(builder) { builder.onResolve({ filter: /^@\/plugins\/generated$/ }, () => ({ path: "generated", namespace: "stub" })); builder.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export const plugins = [];", loader: "js" })); } }],
});
const lib = await import(pathToFileURL(join(outDir, "entry.mjs")).href);

const apps = readApps();
const catalogJson = JSON.parse(readFileSync(join(root, "src/plugins/catalog.json"), "utf8"));
const bundle = apps.map((app) => ({
	id: app.id,
	tables: app.tables,
	migrations: Object.fromEntries([["sqlite", "sqlite"], ["postgres", "pg"], ["mysql", "mysql"]].map(([dialect, folder]) => [dialect, readdirSync(join(app.dir, "migrations", folder)).filter((name) => name.endsWith(".sql")).sort().map((file) => ({ name: file.replace(/\.sql$/, ""), ...(file.endsWith("_baseline.sql") ? { baseline: true } : {}), statements: splitStatements(readFileSync(join(app.dir, "migrations", folder, file), "utf8")) }))])),
}));

/** Like D1: `batch` is one transaction. */
function d1(sqlite) {
	const prepare = (sql) => {
		const statement = {
			sql,
			values: [],
			bind(...values) { statement.values = values; return statement; },
			async all() { return { results: sqlite.prepare(sql).all(...statement.values), success: true, meta: {} }; },
			async run() { const result = sqlite.prepare(sql).run(...statement.values); return { results: [], success: true, meta: { changes: result.changes } }; },
			async first(column) { const row = sqlite.prepare(sql).get(...statement.values); return (column ? row?.[column] : row) ?? null; },
		};
		return statement;
	};
	return {
		prepare,
		async batch(statements) {
			sqlite.exec("BEGIN");
			try {
				const results = [];
				for (const statement of statements) results.push(await statement.run());
				sqlite.exec("COMMIT");
				return results;
			} catch (error) {
				sqlite.exec("ROLLBACK");
				throw error;
			}
		},
	};
}

const coreMigrations = JSON.parse(readFileSync(join(root, "src/lib/migrations/bundle.json"), "utf8")).migrations;
function database() {
	const sqlite = new Database(":memory:");
	sqlite.pragma("foreign_keys = ON");
	for (const migration of coreMigrations) for (const statement of migration.statements) sqlite.exec(statement);
	return { sqlite, db: d1(sqlite) };
}

/** Everything a set of tables consists of, to compare before and after. */
function shape(sqlite, tables) {
	const set = new Set(tables);
	return sqlite.prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND (tbl_name IN (" + tables.map(() => "?").join(",") + ")) AND name NOT LIKE 'sqlite_%' ORDER BY type, name").all(...set).map((row) => `${row.type} ${row.name}: ${row.sql}`);
}
const owned = (id) => apps.find((app) => app.id === id).tables;
const ledger = (sqlite) => sqlite.prepare("SELECT plugin_id, name FROM plugin_migrations ORDER BY plugin_id, name").all();
const opts = (extra = {}) => ({ bundle, includeDisabled: true, ...extra });

test("no table has two owners, and every owned table is in the schema", () => {
	const catalog = apps.map((app) => ({ id: app.id, kind: "app", tables: app.tables }));
	const schema = schemaTableNames(readFileSync(join(root, "src/db/schema/index.ts"), "utf8"));
	const owners = validateOwnedTables(catalog, schema);
	assert.equal(owners.size, apps.reduce((total, app) => total + app.tables.length, 0));
	assert.throws(() => validateOwnedTables([...catalog, { id: "other", kind: "app", tables: ["messages"] }], schema), /both own the table "messages"/);
	assert.throws(() => validateOwnedTables([{ id: "x", kind: "app", tables: ["nope"] }], schema), /not in the schema/);
	assert.throws(() => validateOwnedTables([{ id: "x", kind: "feature", tables: ["users"] }], schema), /only an app can own tables/);
	// Core tables stay unclaimed.
	for (const table of ["users", "domains", "contacts", "dav_collections", "dav_changes", "dav_sync_state", "plugin_migrations"]) assert.equal(owners.has(table), false, table);
	// The catalog the app reads carries the same claims.
	assert.deepEqual(catalogJson.available.filter((plugin) => plugin.tables).map((plugin) => [plugin.id, plugin.tables]).sort(), apps.map((app) => [app.id, app.tables]).sort());
	assert.equal(lib.ownerOfTable("calendar_events"), "app-calendar");
	assert.equal(lib.ownerOfTable("users"), null);
});

test("apps are migrated after the apps they use", () => {
	const order = orderByDependencies([{ id: "booking", requires: { calendar: "*" } }, { id: "calendar", uses: { video: "*" } }, { id: "video" }]).map((plugin) => plugin.id);
	assert.deepEqual(order, ["video", "calendar", "booking"]);
});

test("the generated baselines match the core migrations (--check)", () => {
	for (const [path, content] of generateAll()) assert.equal(readFileSync(path, "utf8"), content, `${path.slice(root.length + 1)} is out of date: run node scripts/generate-app-baselines.mjs`);
});

test("a baseline is only recorded where the tables already exist", async () => {
	const { sqlite, db } = database();
	const before = shape(sqlite, owned("app-calendar"));
	const pending = await lib.getPendingPluginMigrations(db, "sqlite", opts());
	assert.ok(pending.includes("plugin:app-calendar/0000_baseline"));
	const applied = await lib.applyPluginMigrations(db, "sqlite", opts());
	// Booking, Email (send-as addresses) and outside email accounts create their own tables from a numbered file; every other app only records its baseline.
	assert.deepEqual(applied.sort(), [...apps.map((app) => `plugin:${app.id}/0000_baseline`), "plugin:app-booking/0001_bookings", "plugin:app-email/0001_send_as", "plugin:email-client/0001_email_client"].sort());
	assert.deepEqual([...new Set(ledger(sqlite).map((row) => row.plugin_id))].sort(), apps.map((app) => app.id).sort());
	assert.deepEqual(shape(sqlite, owned("app-calendar")), before);
	assert.deepEqual(await lib.applyPluginMigrations(db, "sqlite", opts()), []);
});

test("an app that is switched off waits for its migrations", async () => {
	const { sqlite, db } = database();
	// Every app is on by default; saved choices override.
	let applied = await lib.applyPluginMigrations(db, "sqlite", { bundle });
	assert.ok(applied.includes("plugin:app-calls/0000_baseline"));
	assert.ok(applied.includes("plugin:app-calendar/0000_baseline"));
	// A table made by a numbered file goes with the ledger rows, as "Remove data" does it.
	for (const table of ["bookings", "send_as_addresses", "email_client_messages", "email_client_folders", "email_client_accounts"]) sqlite.exec(`DROP TABLE ${table}`);
	sqlite.prepare("DELETE FROM plugin_migrations").run();
	sqlite.prepare("INSERT INTO plugin_states (plugin_id, enabled, updated_at) VALUES ('app-drive', 0, 1)").run();
	applied = await lib.applyPluginMigrations(db, "sqlite", { bundle });
	assert.ok(!applied.some((name) => name.includes("app-drive")));
	assert.deepEqual(await lib.getPendingPluginMigrations(db, "sqlite", { bundle, only: "app-drive" }), []);
	assert.deepEqual(await lib.applyPluginMigrations(db, "sqlite", { bundle, only: "app-drive", includeDisabled: true }), ["plugin:app-drive/0000_baseline"]);
});

test("cleanup refuses while the app is on, and for Email", () => {
	const entry = (id, extra = {}) => ({ id, name: id, requires: [], ...extra });
	const calendar = entry("calendar");
	const available = [calendar, entry("booking", { requires: ["calendar"] })];
	assert.match(lib.cleanupRefusal(calendar, available, { built: () => true, on: (id) => id === "calendar" }), /Turn calendar off first/);
	assert.match(lib.cleanupRefusal(calendar, available, { built: () => true, on: (id) => id === "booking" }), /booking needs calendar/);
	assert.equal(lib.cleanupRefusal(calendar, available, { built: () => true, on: () => false }), null);
	// An app that is not in the build cannot run, so it counts as off.
	assert.equal(lib.cleanupRefusal(calendar, available, { built: () => false, on: () => true }), null);
	const email = catalogJson.available.find((plugin) => plugin.id === "app-email");
	// Email's data can be removed once it is off: every row goes, the tables stay (other tables hold foreign keys into them).
	assert.equal(lib.cleanupRefusal(email, catalogJson.available, { built: () => true, on: () => false }), null);
	assert.match(lib.cleanupRefusal(email, catalogJson.available, { built: () => true, on: (id) => id === "app-email" }), /Turn Email off first/);
	assert.equal(email.dataRemoval, "empty");
});

test("emptying keeps the tables, clears every row in chunks and lets foreign keys from other tables go with them", async () => {
	const { sqlite, db } = database();
	sqlite.exec("PRAGMA foreign_keys = ON; CREATE TABLE parent (id text PRIMARY KEY); CREATE TABLE child (id text PRIMARY KEY, parent_id text REFERENCES parent(id) ON DELETE cascade); CREATE TABLE outside (id text PRIMARY KEY, parent_id text REFERENCES parent(id) ON DELETE set null);");
	for (let index = 0; index < 1200; index += 1) sqlite.prepare("INSERT INTO parent (id) VALUES (?)").run(`p${index}`);
	sqlite.prepare("INSERT INTO child (id, parent_id) VALUES ('c1', 'p1')").run();
	sqlite.prepare("INSERT INTO outside (id, parent_id) VALUES ('o1', 'p2')").run();
	// Listed child-last on purpose: the first pass may be refused or cascade, a later one finishes.
	const result = await lib.emptyOwnedTables(db, ["parent", "child"]);
	assert.equal(result.failed.size, 0);
	assert.deepEqual(result.remaining, []);
	assert.equal(sqlite.prepare("SELECT COUNT(*) AS c FROM parent").get().c, 0);
	assert.equal(sqlite.prepare("SELECT COUNT(*) AS c FROM child").get().c, 0);
	assert.deepEqual({ ...sqlite.prepare("SELECT id, parent_id FROM outside").get() }, { id: "o1", parent_id: null });
	// A small budget stops early and says what is left; running again finishes.
	for (let index = 0; index < 1200; index += 1) sqlite.prepare("INSERT INTO parent (id) VALUES (?)").run(`q${index}`);
	const partial = await lib.emptyOwnedTables(db, ["parent"], 2);
	assert.deepEqual(partial.remaining, ["parent"]);
	assert.ok(sqlite.prepare("SELECT COUNT(*) AS c FROM parent").get().c > 0);
	assert.deepEqual((await lib.emptyOwnedTables(db, ["parent"])).remaining, []);
});

test("cleanup drops the tables and the ledger rows, and a reinstall runs the baseline again", async () => {
	const { sqlite, db } = database();
	await lib.applyPluginMigrations(db, "sqlite", opts());
	const tables = owned("app-calendar");
	const before = shape(sqlite, tables);
	const { dropped, failed } = await lib.dropOwnedTables(db, tables);
	assert.equal(failed.size, 0);
	assert.deepEqual(dropped.sort(), [...tables].sort());
	await lib.forgetPluginMigrations(db, "app-calendar");
	assert.deepEqual(shape(sqlite, tables), []);
	assert.equal(sqlite.prepare("SELECT COUNT(*) AS c FROM sqlite_master WHERE name LIKE 'dav_changes_calendar_events%'").get().c, 0);
	assert.ok(!ledger(sqlite).some((row) => row.plugin_id === "app-calendar"));
	// Core and the other apps are untouched.
	assert.ok(sqlite.prepare("SELECT 1 FROM sqlite_master WHERE name = 'dav_changes'").get());
	assert.ok(ledger(sqlite).some((row) => row.plugin_id === "app-drive"));
	assert.deepEqual(await lib.applyPluginMigrations(db, "sqlite", opts({ only: "app-calendar" })), ["plugin:app-calendar/0000_baseline"]);
	assert.deepEqual(shape(sqlite, tables), before);
	// The restored tables work, triggers included.
	sqlite.prepare("SELECT 1").run();
});

test("a later numbered migration applies after the baseline, on both paths", async () => {
	const extra = (list) => list.map((plugin) => plugin.id === "app-booking" ? { ...plugin, migrations: { ...plugin.migrations, sqlite: [...plugin.migrations.sqlite, { name: "0002_note", statements: ["ALTER TABLE booking_events ADD COLUMN note_for_test text"] }] } } : plugin);
	// An existing install: the baseline is recorded, the new file runs.
	const first = database();
	await lib.applyPluginMigrations(first.db, "sqlite", opts({ bundle: bundle }));
	assert.deepEqual(await lib.applyPluginMigrations(first.db, "sqlite", opts({ bundle: extra(bundle) })), ["plugin:app-booking/0002_note"]);
	assert.ok(first.sqlite.prepare("PRAGMA table_info(booking_events)").all().some((column) => column.name === "note_for_test"));
	// After "Remove data": the baseline creates the tables, then the file runs.
	await lib.dropOwnedTables(first.db, owned("app-booking"));
	await lib.forgetPluginMigrations(first.db, "app-booking");
	assert.deepEqual(await lib.applyPluginMigrations(first.db, "sqlite", opts({ bundle: extra(bundle) })), ["plugin:app-booking/0000_baseline", "plugin:app-booking/0001_bookings", "plugin:app-booking/0002_note"]);
	assert.ok(first.sqlite.prepare("PRAGMA table_info(booking_events)").all().some((column) => column.name === "note_for_test"));
});

test("a half-removed app is repaired instead of skipped", async () => {
	const { sqlite, db } = database();
	await lib.applyPluginMigrations(db, "sqlite", opts());
	const before = shape(sqlite, owned("app-drive"));
	sqlite.exec("DROP TABLE drive_shares");
	await lib.forgetPluginMigrations(db, "app-drive");
	assert.deepEqual(await lib.applyPluginMigrations(db, "sqlite", opts({ only: "app-drive" })), ["plugin:app-drive/0000_baseline"]);
	assert.deepEqual(shape(sqlite, owned("app-drive")), before);
});

test("PostgreSQL: each baseline recreates exactly what the core migrations made", async (context) => {
	let PGlite;
	try {
		({ PGlite } = await import("@electric-sql/pglite"));
	} catch {
		context.skip("PGlite is not installed");
		return;
	}
	const pg = new PGlite();
	for (const file of readdirSync(join(root, "drizzle/migrations-pg")).filter((name) => name.endsWith(".sql")).sort()) for (const statement of splitStatements(readFileSync(join(root, "drizzle/migrations-pg", file), "utf8"))) await pg.exec(statement);
	const snapshot = async (tables) => {
		const list = `(${tables.map((table) => `'${table}'`).join(",")})`;
		const columns = (await pg.query(`select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public' and table_name in ${list} order by 1, 2`)).rows;
		const indexes = (await pg.query(`select indexdef from pg_indexes where schemaname = 'public' and tablename in ${list} order by 1`)).rows;
		const constraints = (await pg.query(`select conrelid::regclass::text as r, conname, pg_get_constraintdef(oid) as d from pg_constraint where conrelid in (select oid from pg_class where relname in ${list} and relnamespace = 'public'::regnamespace) order by 1, 2`)).rows;
		const triggers = (await pg.query(`select tgname, pg_get_triggerdef(oid) as d from pg_trigger where not tgisinternal and tgrelid in (select oid from pg_class where relname in ${list}) order by 1`)).rows;
		return JSON.stringify({ columns, indexes, constraints, triggers });
	};
	for (const app of apps) {
		const baseline = readFileSync(join(app.dir, "migrations/pg/0000_baseline.sql"), "utf8");
		const functions = [...new Set([...baseline.matchAll(/FUNCTION (\w+)\(/g)].map((match) => match[1]))];
		const before = await snapshot(app.tables);
		const sources = (await pg.query("select proname, md5(prosrc) as m from pg_proc where proname = any($1) order by 1", [functions])).rows;
		for (const table of app.tables) await pg.exec(`DROP TABLE IF EXISTS "${table}" CASCADE`);
		for (const name of functions) await pg.exec(`DROP FUNCTION IF EXISTS ${name}() CASCADE`);
		for (const statement of splitStatements(baseline)) await pg.exec(statement);
		assert.equal(await snapshot(app.tables), before, app.id);
		assert.deepEqual((await pg.query("select proname, md5(prosrc) as m from pg_proc where proname = any($1) order by 1", [functions])).rows, sources, `${app.id} functions`);
	}
	await pg.close();
});
