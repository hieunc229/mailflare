import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const directory = mkdtempSync(join(process.env.TMPDIR ?? root, "mailflare-imap-mark-"));
after(() => rmSync(directory, { recursive: true, force: true }));
await build({
	stdin: {
		contents: `
			export { SqliteDatabase } from "./server/runtime/sqlite-database.ts";
			export { applyMigrations } from "./server/runtime/migrate.ts";
			export { syncMailbox } from "./src/lib/imap/sync.ts";
		`,
		resolveDir: root,
		sourcefile: "imap-mark-test-entry.ts",
	},
	outfile: join(directory, "entry.mjs"),
	bundle: true,
	platform: "node",
	format: "esm",
	target: "node24",
	tsconfig: join(root, "tsconfig.json"),
	packages: "external",
	alias: { "cloudflare:workers": "./server/runtime/cloudflare-workers.ts" },
	logLevel: "silent",
});
const { SqliteDatabase, applyMigrations, syncMailbox } = await import(pathToFileURL(join(directory, "entry.mjs")).href);

const MIGRATION = "0105_imap_private_mark";

/** The migrations as they were before the mark column: every file but this one, with the journal cut to match. */
function before() {
	const staged = mkdtempSync(join(directory, "before-"));
	cpSync(join(root, "drizzle/migrations"), staged, { recursive: true });
	rmSync(join(staged, `${MIGRATION}.sql`));
	const journalPath = join(staged, "meta", "_journal.json");
	const journal = JSON.parse(readFileSync(journalPath, "utf8"));
	journal.entries = journal.entries.filter((entry) => entry.tag !== MIGRATION);
	writeFileSync(journalPath, JSON.stringify(journal));
	return staged;
}

test("the migration is the last one of the SQLite history", () => {
	const names = readdirSync(join(root, "drizzle/migrations")).filter((name) => name.endsWith(".sql")).sort();
	assert.equal(names.at(-1), `${MIGRATION}.sql`);
});

test("upgrading marks the UIDs of private rows with their owner and leaves the rest public", async (t) => {
	const database = new SqliteDatabase(":memory:");
	t.after(() => database.db.close());
	await applyMigrations(database, before());
	const sqlite = database.db;
	sqlite.exec(`
		INSERT INTO users (id, email, password_hash, name, role, created_at) VALUES ('u1', 'u1@example.test', 'x', 'U', 'user', 1), ('u2', 'u2@example.test', 'x', 'U2', 'user', 1);
		INSERT INTO domains (id, user_id, hostname, zone_id, created_at) VALUES ('d1', 'u1', 'example.test', 'z', 1);
		INSERT INTO mailboxes (id, user_id, domain_id, local_part, created_at) VALUES ('m1', 'u1', 'd1', 'me', 1);
		INSERT INTO messages (id, user_id, mailbox_id, direction, from_addr, to_addr, status, subject, created_at, private_draft) VALUES
			('priv', 'u2', 'm1', 'outbound', 'a@b.test', 'me@example.test', 'received', 's', 10, 1),
			('plain', 'u2', 'm1', 'inbound', 'a@b.test', 'me@example.test', 'received', 's', 11, 0);
		INSERT INTO imap_mailbox_state (mailbox_id, jmap_seq, modseq) VALUES ('m1', 0, 5);
		INSERT INTO imap_folder_state (id, mailbox_id, folder_key, uidvalidity, uid_next, highest_modseq) VALUES ('m1:inbox', 'm1', 'inbox', 1700000000, 3, 4);
		INSERT INTO imap_uids (mailbox_id, folder_key, uid, message_id, modseq, content_hash) VALUES ('m1', 'inbox', 1, 'priv', 3, NULL), ('m1', 'inbox', 2, 'plain', 4, NULL);
	`);
	await applyMigrations(database, join(root, "drizzle/migrations"));
	const marks = Object.fromEntries(sqlite.prepare("SELECT message_id, private_user_id AS mark FROM imap_uids").all().map((row) => [row.message_id, row.mark]));
	assert.deepEqual(marks, { priv: "u2", plain: null });
	// A row indexed before the mark existed is released like any other: new UID, one plain EXISTS for the other users, no reset.
	sqlite.prepare("UPDATE messages SET private_draft = 0 WHERE id = 'priv'").run();
	await syncMailbox({ DB: database }, "m1");
	const after = sqlite.prepare("SELECT uid, private_user_id AS mark FROM imap_uids WHERE message_id = 'priv'").get();
	assert.equal(after.mark, null);
	assert.equal(after.uid, 3);
	assert.deepEqual(sqlite.prepare("SELECT uid, private_user_id AS mark FROM imap_expunged").all().map((row) => ({ ...row })), [{ uid: 1, mark: "u2" }]);
});
