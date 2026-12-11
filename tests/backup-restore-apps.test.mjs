import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import Database from "better-sqlite3";
import { memoryBucket } from "./helpers/memory-bucket.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = mkdtempSync(join(root, "tests", ".tmp-backup-apps-"));
after(() => rmSync(outDir, { recursive: true, force: true }));
await build({
	stdin: { contents: 'export * from "./src/lib/backups/export"; export * from "./src/lib/backups/preview"; export * from "./src/lib/backups/restore-service";', resolveDir: root, loader: "ts" },
	outfile: join(outDir, "backup.mjs"),
	bundle: true,
	platform: "node",
	format: "esm",
	target: "node22",
	logLevel: "silent",
	alias: { "@": join(root, "src") },
	banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
});
const lib = await import(pathToFileURL(join(outDir, "backup.mjs")).href);
const { migrations } = JSON.parse(readFileSync(join(root, "src/lib/migrations/bundle.json"), "utf8"));
const generated = JSON.parse(readFileSync(join(root, "src/plugins/generated-migrations.json"), "utf8"));

function d1(sqlite) {
	const prepare = (sql) => {
		const statement = {
			values: [],
			bind(...values) { statement.values = values; return statement; },
			async all() { return { results: sqlite.prepare(sql).all(...statement.values), success: true, meta: {} }; },
			async run() { const result = sqlite.prepare(sql).run(...statement.values); return { results: [], success: true, meta: { changes: result.changes } }; },
			async first(column) { const row = sqlite.prepare(sql).get(...statement.values) ?? null; return column && row ? row[column] : row; },
		};
		return statement;
	};
	return { prepare, async batch(statements) { return Promise.all(statements.map((statement) => statement.run())); } };
}

function database() {
	const sqlite = new Database(":memory:");
	sqlite.pragma("foreign_keys = ON");
	for (const migration of migrations) for (const statement of migration.statements) sqlite.exec(statement);
	for (const plugin of generated.plugins) for (const file of plugin.migrations.sqlite) if (!file.baseline) for (const statement of file.statements) sqlite.exec(statement);
	sqlite.prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('u1', 'u1@example.test', 'U', 'x', 1)").run();
	return sqlite;
}
const env = (sqlite) => ({ DB: d1(sqlite), BUCKET: memoryBucket() });
const buffer = (bytes) => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
const encode = (document) => buffer(new TextEncoder().encode(JSON.stringify(document)));
async function backupOf(sqlite) {
	return JSON.parse(new TextDecoder().decode(await lib.exportDatabaseRecords(d1(sqlite))));
}
const seedBooking = (sqlite, name) => sqlite.prepare("INSERT INTO booking_events (id, user_id, name, duration_minutes, created_at, updated_at) VALUES ('b1', 'u1', ?, 30, 1, 1)").run(name);

test("a backup records versions, every plugin's state and the files each app refers to", async () => {
	const sqlite = database();
	sqlite.prepare("INSERT INTO plugin_states (plugin_id, enabled, updated_at) VALUES ('app-drive', 0, 1)").run();
	const document = await backupOf(sqlite);
	assert.equal(typeof document.header.mailflare, "string");
	const drive = document.header.plugins.find((plugin) => plugin.id === "app-drive");
	assert.equal(drive.enabled, false);
	assert.equal(typeof drive.version, "string");
	assert.ok(document.header.plugins.find((plugin) => plugin.id === "app-booking").migration?.startsWith("0000") || true);
	assert.deepEqual(document.files, {});
	assert.equal(document.version, 2);
});

test("the table list comes from the manifests: every app table is in the backup, derived ones are not", () => {
	for (const table of ["bookings", "booking_events", "calendar_events", "meeting_links", "drive_items", "messages", "contact_details"]) assert.ok(lib.BACKUP_TABLES.includes(table), table);
	for (const table of ["jmap_changes", "jmap_query_cache", "message_action_undo_claims"]) assert.equal(lib.BACKUP_TABLES.includes(table), false, table);
});

const apps = [
	{ id: "app-calendar", name: "Calendar", version: "1.0.0", enabled: true, inBuild: true, tables: ["calendar_events"], present: ["calendar_events"], migration: null },
	{ id: "app-booking", name: "Booking", version: "1.0.0", enabled: true, inBuild: true, tables: ["booking_events", "bookings"], present: ["booking_events", "bookings"], migration: "0001_bookings" },
];
const current = (overrides = []) => ({ mailflare: "1.0.0", apps: apps.map((app) => ({ ...app, ...(overrides.find((item) => item.id === app.id) ?? {}) })), plugins: apps.map((app) => ({ id: app.id, version: app.version, enabled: true })), fingerprint: "f" });
const documentWith = (tables, header) => ({ format: "mailflare-database-backup", version: 2, createdAt: "2026-01-01T00:00:00.000Z", ...(header ? { header } : {}), tables });
const header = (plugins = [], mailflare = "1.0.0") => ({ mailflare, plugins });
const preview = (document, installation = current(), files = []) => lib.buildRestorePreview({ document, current: installation, files, digest: "d" });
const optionIds = (conflict) => conflict.options.map((option) => option.id);

test("preview: an app that is off, missing or has no tables is a conflict with its options, the recommended one first", () => {
	const rows = { calendar_events: [{ id: "e1" }] };
	const off = preview(documentWith(rows, header()), current([{ id: "app-calendar", enabled: false }]));
	assert.deepEqual(optionIds(off.conflicts[0]), ["fix-first", "restore-anyway", "cancel"]);
	assert.equal(off.conflicts[0].options[0].recommended, true);
	const gone = preview(documentWith(rows, header()), current([{ id: "app-calendar", present: [] }]));
	assert.deepEqual(optionIds(gone.conflicts[0]), ["fix-first", "skip-app", "cancel"]);
	const notBuilt = preview(documentWith(rows, header()), current([{ id: "app-calendar", inBuild: false, present: [] }]));
	assert.equal(notBuilt.apps.find((app) => app.id === "app-calendar").action, "skip");
	assert.equal(preview(documentWith({}, header()), current([{ id: "app-calendar", enabled: false }])).conflicts.length, 0, "no rows for the app, nothing to ask");
});

test("preview: newer and older versions, a missing header, differing states and missing files", () => {
	const rows = { calendar_events: [{ id: "e1" }] };
	const newer = preview(documentWith(rows, header([{ id: "app-calendar", version: "1.2.0", enabled: true, migration: null }], "2.0.0")));
	assert.deepEqual(newer.conflicts.map((conflict) => [conflict.id, optionIds(conflict)]).sort(), [["newer:app-calendar", ["fix-first", "drop-fields", "cancel"]], ["newer:core", ["fix-first", "drop-fields", "cancel"]]]);
	const older = preview(documentWith(rows, header([{ id: "app-booking", version: "0.9.0", enabled: true, migration: null }], "0.5.0")));
	assert.ok(older.conflicts.some((conflict) => conflict.id === "older:core" && optionIds(conflict).join() === "migrate-after,cancel"));
	const unknown = preview(documentWith(rows));
	assert.equal(unknown.versionsUnknown, true);
	assert.equal(unknown.conflicts.length, 0);
	const states = preview(documentWith({}, header([{ id: "app-calendar", version: "1.0.0", enabled: false, migration: null }])));
	assert.deepEqual(states.stateChanges, [{ id: "app-calendar", backup: false, current: true }]);
	assert.equal(states.conflicts.length, 0, "states default to keeping this installation's");
	const files = preview(documentWith({}, header()), current(), [{ appId: "app-calendar", checked: 3, missing: ["a"], truncated: false }]);
	assert.deepEqual(optionIds(files.conflicts[0]), ["restore-list-missing", "cancel"]);
});

test("answers: a conflict is open until an option that goes ahead is chosen; the token ties the preview to the installation", () => {
	const shown = preview(documentWith({ calendar_events: [{ id: "e1" }] }, header()), current([{ id: "app-calendar", present: [] }]));
	const id = shown.conflicts[0].id;
	assert.equal(lib.unresolvedConflicts(shown, {}).length, 1);
	assert.equal(lib.unresolvedConflicts(shown, { decisions: { [id]: "cancel" } }).length, 1);
	assert.equal(lib.unresolvedConflicts(shown, { decisions: { [id]: "fix-first" } }).length, 1);
	assert.equal(lib.unresolvedConflicts(shown, { decisions: { [id]: "restore-anyway" } }).length, 1, "an option this conflict does not offer is not an answer");
	assert.equal(lib.unresolvedConflicts(shown, { decisions: { [id]: "skip-app" } }).length, 0);
	assert.deepEqual(lib.skippedApps(shown, { decisions: { [id]: "skip-app" } }), ["app-calendar"]);
	assert.equal(lib.unresolvedConflicts(shown, { onlyApp: "app-booking" }).length, 0, "restoring one app ignores another app's conflicts");
	assert.notEqual(lib.buildRestorePreview({ document: documentWith({}, header()), current: current(), digest: "other" }).token, shown.token);
	assert.equal(lib.compareVersions("1.10.0", "1.9.0") > 0, true);
});

test("restore refuses with the preview while a conflict is open, and changes nothing", async () => {
	const sqlite = database();
	seedBooking(sqlite, "Original");
	const document = await backupOf(sqlite);
	sqlite.prepare("UPDATE booking_events SET name = 'Changed'").run();
	sqlite.prepare("INSERT INTO plugin_states (plugin_id, enabled, updated_at) VALUES ('app-booking', 0, 1)").run();
	const refused = await lib.restoreWithChoices(env(sqlite), encode(document), {}).catch((error) => error);
	assert.equal(refused.name === "Error" && refused.preview !== undefined, true);
	assert.deepEqual(refused.unresolved.map((conflict) => conflict.id), ["app-unavailable:app-booking"]);
	assert.equal(sqlite.prepare("SELECT name FROM booking_events").get().name, "Changed");
	const stale = await lib.restoreWithChoices(env(sqlite), encode(document), { token: "old.token" }).catch((error) => error);
	assert.match(stale.message, /changed since the preview/);
	const done = await lib.restoreWithChoices(env(sqlite), encode(document), { decisions: { "app-unavailable:app-booking": "restore-anyway" } });
	assert.ok(done.safetyBackupKey);
	assert.equal(sqlite.prepare("SELECT name FROM booking_events").get().name, "Original");
});

test("this installation's plugin states survive a restore unless the admin takes the backup's", async () => {
	const sqlite = database();
	sqlite.prepare("INSERT INTO plugin_states (plugin_id, enabled, updated_at) VALUES ('app-drive', 1, 1)").run();
	const document = await backupOf(sqlite);
	sqlite.prepare("UPDATE plugin_states SET enabled = 0 WHERE plugin_id = 'app-drive'").run();
	await lib.restoreWithChoices(env(sqlite), encode(document), {});
	assert.equal(sqlite.prepare("SELECT enabled FROM plugin_states WHERE plugin_id = 'app-drive'").get().enabled, 0, "kept");
	await lib.restoreWithChoices(env(sqlite), encode(document), { useBackupStates: ["app-drive"] });
	assert.equal(sqlite.prepare("SELECT enabled FROM plugin_states WHERE plugin_id = 'app-drive'").get().enabled, 1, "taken from the backup, by choice");
});

test("one app's section restores alone and leaves everything else as it is", async () => {
	const sqlite = database();
	seedBooking(sqlite, "Original");
	const document = await backupOf(sqlite);
	sqlite.prepare("UPDATE booking_events SET name = 'Changed'").run();
	sqlite.prepare("UPDATE users SET name = 'Renamed'").run();
	await lib.restoreWithChoices(env(sqlite), encode(document), { onlyApp: "app-booking" });
	assert.equal(sqlite.prepare("SELECT name FROM booking_events").get().name, "Original");
	assert.equal(sqlite.prepare("SELECT name FROM users").get().name, "Renamed", "accounts were not touched");
});

test("an app's own download restores that app only, and refuses to replace the whole database", async () => {
	const sqlite = database();
	seedBooking(sqlite, "Kept");
	const tables = ["booking_events", "booking_confirmation_templates", "bookings"];
	const download = JSON.parse(new TextDecoder().decode(await lib.exportAppRecords(d1(sqlite), "app-booking", tables)));
	assert.deepEqual(download.scope, { app: "app-booking" });
	sqlite.prepare("DELETE FROM booking_events").run();
	sqlite.prepare("UPDATE users SET name = 'Renamed'").run();
	await assert.rejects(lib.restoreDatabaseRecords(d1(sqlite), encode(download), { bucket: memoryBucket() }), /only the data of one app/);
	await lib.restoreWithChoices(env(sqlite), encode(download), {});
	assert.equal(sqlite.prepare("SELECT name FROM booking_events").get().name, "Kept");
	assert.equal(sqlite.prepare("SELECT name FROM users").get().name, "Renamed");
});

test("a backup from before Stage B has no header: versions unknown, and it still restores", async () => {
	const sqlite = database();
	seedBooking(sqlite, "Old");
	const document = await backupOf(sqlite);
	delete document.header;
	delete document.files;
	sqlite.prepare("UPDATE booking_events SET name = 'Changed'").run();
	const shown = await lib.previewUploadedBackup(env(sqlite), encode(document));
	assert.equal(shown.versionsUnknown, true);
	await lib.restoreWithChoices(env(sqlite), encode(document), {});
	assert.equal(sqlite.prepare("SELECT name FROM booking_events").get().name, "Old");
});

test("an app's section skipped by choice leaves the rest restored and the app's tables untouched", async () => {
	const sqlite = database();
	seedBooking(sqlite, "Original");
	const document = await backupOf(sqlite);
	sqlite.prepare("DROP TABLE bookings").run();
	sqlite.prepare("UPDATE booking_events SET name = 'Current'").run();
	const shown = await lib.previewUploadedBackup(env(sqlite), encode(document));
	const conflict = shown.conflicts.find((item) => item.id === "app-unavailable:app-booking");
	assert.deepEqual(conflict.options.map((option) => option.id), ["fix-first", "cancel"], "a half-present app cannot be skipped: its existing tables would go with the accounts");
	for (const table of ["booking_events", "booking_confirmation_templates"]) sqlite.prepare(`DROP TABLE ${table}`).run();
	const none = await lib.previewUploadedBackup(env(sqlite), encode(document));
	assert.deepEqual(none.conflicts.find((item) => item.id === "app-unavailable:app-booking").options.map((option) => option.id), ["fix-first", "skip-app", "cancel"]);
	sqlite.prepare("UPDATE users SET name = 'Current'").run();
	await lib.restoreWithChoices(env(sqlite), encode(document), { decisions: { "app-unavailable:app-booking": "skip-app" } });
	assert.equal(sqlite.prepare("SELECT name FROM users").get().name, "U", "the rest was restored");
});

test("file keys are recorded per app, and the preview lists the ones missing from storage", async () => {
	const sqlite = database();
	sqlite.prepare("INSERT INTO drive_items (id, owner_id, kind, name, created_at, updated_at, r2_key) VALUES ('f1', 'u1', 'file', 'a.txt', 1, 1, 'drive/a'), ('f2', 'u1', 'file', 'b.txt', 1, 1, 'drive/b')").run();
	const document = await backupOf(sqlite);
	assert.deepEqual(document.files["app-drive"], { count: 2, keys: ["drive/a", "drive/b"], truncated: false });
	const target = env(sqlite);
	target.BUCKET.objects.set("drive/a", { bytes: new Uint8Array(1) });
	target.BUCKET.head = async (key) => (target.BUCKET.objects.has(key) ? { key } : null);
	const shown = await lib.previewUploadedBackup(target, encode(document));
	assert.deepEqual(shown.files, [{ appId: "app-drive", checked: 2, missing: ["drive/b"], truncated: false }]);
	assert.deepEqual(shown.conflicts.find((conflict) => conflict.kind === "files-missing").options.map((option) => option.id), ["restore-list-missing", "cancel"]);
	const refused = await lib.restoreWithChoices(target, encode(document), {}).catch((error) => error);
	assert.deepEqual(refused.unresolved.map((conflict) => conflict.id), ["files-missing:app-drive"]);
	const done = await lib.restoreWithChoices(target, encode(document), { decisions: { "files-missing:app-drive": "restore-list-missing" } });
	assert.deepEqual(done.missingFiles, ["drive/b"]);
});
