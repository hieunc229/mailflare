import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import Database from "better-sqlite3";
import { build } from "esbuild";
import { memoryBucket } from "./helpers/memory-bucket.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = mkdtempSync(join(root, "tests", ".tmp-backup-app-tables-"));
after(() => rmSync(outDir, { recursive: true, force: true }));
await build({
	stdin: { contents: 'export * from "./src/lib/backups/export";', resolveDir: root, loader: "ts" },
	outfile: join(outDir, "backup.mjs"),
	bundle: true,
	platform: "node",
	format: "esm",
	target: "node22",
	logLevel: "silent",
	alias: { "@": join(root, "src") },
	banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
});
const { exportDatabaseRecords, restoreDatabaseRecords } = await import(pathToFileURL(join(outDir, "backup.mjs")).href);
const { migrations } = JSON.parse(readFileSync(join(root, "src/lib/migrations/bundle.json"), "utf8"));

function d1(sqlite) {
	const prepare = (sql) => {
		const statement = {
			values: [],
			bind(...values) { statement.values = values; return statement; },
			async all() { return { results: sqlite.prepare(sql).all(...statement.values), success: true, meta: {} }; },
			async run() { const result = sqlite.prepare(sql).run(...statement.values); return { results: [], success: true, meta: { changes: result.changes } }; },
			async first() { return sqlite.prepare(sql).get(...statement.values) ?? null; },
		};
		return statement;
	};
	return { prepare, async batch(statements) { return Promise.all(statements.map((statement) => statement.run())); } };
}
function database() {
	const sqlite = new Database(":memory:");
	sqlite.pragma("foreign_keys = ON");
	for (const migration of migrations) for (const statement of migration.statements) sqlite.exec(statement);
	sqlite.exec("insert into users (id, email, password_hash, name, created_at) values ('u','u@x.test','h','U',1)");
	return sqlite;
}
const toBuffer = (backup) => backup.buffer.slice(backup.byteOffset, backup.byteOffset + backup.byteLength);
const driveTables = ["drive_shares", "drive_upload_parts", "drive_items"];
const removeDrive = (sqlite, off) => {
	for (const table of driveTables) sqlite.exec(`drop table ${table}`);
	if (off) sqlite.exec("insert into plugin_states (plugin_id, enabled, updated_at) values ('app-drive', 0, 1)");
};

test("a switched-off app whose tables are gone is written as empty, and its rows are skipped on restore", async () => {
	const source = database();
	source.exec("insert into drive_items (id, owner_id, kind, name, created_at, updated_at) values ('i','u','folder','F',1,1)");
	const withDrive = await exportDatabaseRecords(d1(source));
	const target = database();
	removeDrive(target, true);
	const backup = await exportDatabaseRecords(d1(target));
	assert.deepEqual(JSON.parse(Buffer.from(backup).toString("utf8")).tables.drive_items, []);
	await restoreDatabaseRecords(d1(target), toBuffer(withDrive), { bucket: memoryBucket() });
	assert.equal(target.prepare("select count(*) as n from users").get().n, 1);
});

test("missing tables of an app that is on still mean migrations are pending", async () => {
	const source = database();
	source.exec("insert into drive_items (id, owner_id, kind, name, created_at, updated_at) values ('i','u','folder','F',1,1)");
	const withDrive = await exportDatabaseRecords(d1(source));
	const target = database();
	removeDrive(target, false);
	await assert.rejects(restoreDatabaseRecords(d1(target), toBuffer(withDrive), { bucket: memoryBucket() }), /Apply pending database migrations before restoring the Drive tables/);
	assert.equal(target.prepare("select count(*) as n from users").get().n, 1);
});
