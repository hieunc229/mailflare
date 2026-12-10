import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "mailflare-shared-sync-"));
after(() => rmSync(dir, { recursive: true, force: true }));
await build({
	entryPoints: { s: join(root, "src/lib/plugins/shared-sync.ts") }, outdir: dir, outExtension: { ".js": ".mjs" }, bundle: true, platform: "node", format: "esm", logLevel: "silent",
	alias: { "@": join(root, "src") }, external: ["better-sqlite3", "pg", "postgres", "mysql2", "@neondatabase/serverless", "@planetscale/database", "@libsql/client", "@electric-sql/pglite", "bun:sqlite", "cloudflare:workers"],
	plugins: [{ name: "db", setup(b) {
		b.onResolve({ filter: /^@\/db$/ }, () => ({ path: "db", namespace: "mock" }));
		b.onLoad({ filter: /.*/, namespace: "mock" }, () => ({ loader: "js", contents: "export function getDb() { return globalThis.__db; }" }));
	} }],
});
const { clearSharedSyncRows } = await import(pathToFileURL(join(dir, "s.mjs")).href);
const { migrations } = JSON.parse(readFileSync(join(root, "src/lib/migrations/bundle.json"), "utf8"));
const sqlite = new Database(":memory:");
for (const migration of migrations) for (const statement of migration.statements) sqlite.exec(statement);
globalThis.__db = drizzle(sqlite);
sqlite.prepare("INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('u1', 'u1@x.test', 'U', 'x', 'user', 1)").run();
const count = (table, where = "1=1") => sqlite.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${where}`).get().n;

test("removing Calendar's data clears its sync rows and leaves Contacts' alone", async () => {
	sqlite.prepare("INSERT INTO dav_collections (id, user_id, kind, created_at, updated_at) VALUES ('cal:u1', 'u1', 'calendar', 1, 1), ('card:u1', 'u1', 'addressbook', 1, 1)").run();
	sqlite.prepare("INSERT INTO dav_changes (collection_id, object_key, change_type) VALUES ('cal:u1', 'e1', 'created'), ('card:u1', 'c1', 'created')").run();
	sqlite.prepare("INSERT INTO dav_sync_state (collection_id, epoch, floor) VALUES ('cal:u1', 'old', 3), ('card:u1', 'old', 0)").run();
	await clearSharedSyncRows({}, "app-calendar");
	assert.equal(count("dav_changes", "collection_id LIKE 'cal:%'"), 0);
	assert.equal(count("dav_sync_state", "collection_id LIKE 'cal:%'"), 0);
	assert.equal(count("dav_collections", "kind = 'calendar'"), 0);
	assert.equal(count("dav_changes", "collection_id LIKE 'card:%'"), 1);
	assert.equal(count("dav_sync_state", "collection_id LIKE 'card:%'"), 1);
	assert.equal(count("dav_collections", "kind = 'addressbook'"), 1);
	await clearSharedSyncRows({}, "app-contacts");
	assert.equal(count("dav_changes"), 0);
	await clearSharedSyncRows({}, "app-drive");
});
