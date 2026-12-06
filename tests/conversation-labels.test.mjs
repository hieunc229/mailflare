import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = mkdtempSync(join(root, "tests", ".tmp-conversation-labels-"));
after(() => rmSync(outDir, { recursive: true, force: true }));

await build({
	stdin: {
		contents: `
			export { applyFolderLabel, labelsForRows, listConversationLabels, setConversationLabel } from "./src/lib/labels/service";
			export { conversationForUser } from "./src/lib/notes/service";
			export { getDb } from "./src/db";
		`,
		resolveDir: root,
		loader: "ts",
	},
	outfile: join(outDir, "labels.mjs"),
	bundle: true,
	platform: "node",
	format: "esm",
	target: "node22",
	tsconfig: join(root, "tsconfig.json"),
	external: ["better-sqlite3", "drizzle-orm", "drizzle-orm/*"],
	logLevel: "silent",
});
await build({
	entryPoints: {
		database: join(root, "server/runtime/sqlite-database.ts"),
		migrate: join(root, "server/runtime/migrate.ts"),
	},
	outdir: outDir,
	outExtension: { ".js": ".mjs" },
	bundle: true,
	platform: "node",
	format: "esm",
	target: "node22",
	tsconfig: join(root, "tsconfig.json"),
	external: ["better-sqlite3", "drizzle-orm", "drizzle-orm/*"],
	logLevel: "silent",
});

const load = (name) => import(pathToFileURL(join(outDir, `${name}.mjs`)).href);
const labels = await load("labels");
const { SqliteDatabase } = await load("database");
const { applyMigrations } = await load("migrate");

const seconds = (date) => Math.floor(date.getTime() / 1000);
const owner = { id: "owner", role: "user" };

async function createFixture(t) {
	const database = new SqliteDatabase(join(outDir, `${crypto.randomUUID()}.sqlite`));
	t.after(() => database.db.close());
	await applyMigrations(database, join(root, "drizzle/migrations"));
	const now = seconds(new Date());
	const run = (sql, ...params) => database.db.prepare(sql).run(...params);
	run("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('owner', 'owner@example.com', 'Olivia', 'x', ?)", now);
	run("INSERT INTO domains (id, user_id, hostname, zone_id, created_at) VALUES ('d1', 'owner', 'example.com', 'zone', ?)", now);
	run("INSERT INTO mailboxes (id, user_id, domain_id, local_part, type, created_at) VALUES ('support', 'owner', 'd1', 'support', 'shared', ?)", now);
	run("INSERT INTO mailboxes (id, user_id, domain_id, local_part, type, created_at) VALUES ('other', 'owner', 'd1', 'other', 'shared', ?)", now);
	run("INSERT INTO folders (id, user_id, mailbox_id, name, color, created_at) VALUES ('orders', 'owner', 'support', 'Orders', '#2563eb', ?)", now);
	run("INSERT INTO folders (id, user_id, mailbox_id, name, color, created_at) VALUES ('billing', 'owner', 'other', 'Billing', '#dc2626', ?)", now);
	const addMessage = (id, threadId = "thread-1", mailboxId = "support") => run(
		"INSERT INTO messages (id, mailbox_id, user_id, direction, from_addr, to_addr, subject, status, thread_id, created_at) VALUES (?, ?, 'owner', 'inbound', 'maya@acme.test', ?, 'Help', 'received', ?, ?)",
		id, mailboxId, `${mailboxId}@example.com`, threadId, now,
	);
	const db = labels.getDb({ DB: database });
	const conversation = async (messageId) => {
		const found = await labels.conversationForUser(db, owner, messageId);
		assert.ok(found);
		return found;
	};
	const messageRow = (id) => database.db.prepare("SELECT status, folder_id FROM messages WHERE id = ?").get(id);
	return { db, run, addMessage, conversation, messageRow };
}

test("a label marks the whole conversation and leaves the mail in the inbox", async (t) => {
	const { db, addMessage, conversation, messageRow } = await createFixture(t);
	addMessage("m1");
	addMessage("m2");
	assert.equal(await labels.setConversationLabel(db, await conversation("m1"), "orders", true), true);
	assert.equal(await labels.setConversationLabel(db, await conversation("m1"), "orders", true), true);
	const fromOther = await labels.listConversationLabels(db, await conversation("m2"));
	assert.deepEqual(fromOther, [{ id: "orders", name: "Orders", color: "#2563eb" }]);
	assert.deepEqual(messageRow("m1"), { status: "received", folder_id: null });
	assert.equal(await labels.setConversationLabel(db, await conversation("m2"), "billing", false), false);
	assert.equal(await labels.setConversationLabel(db, await conversation("m2"), "orders", false), true);
	assert.deepEqual(await labels.listConversationLabels(db, await conversation("m1")), []);
});

test("a routing label is stored on the conversation without a folder id", async (t) => {
	const { db, addMessage, conversation } = await createFixture(t);
	addMessage("m1");
	await labels.applyFolderLabel(db, "support", "thread-1", "orders");
	await labels.applyFolderLabel(db, "support", "thread-1", "orders");
	assert.deepEqual(await labels.listConversationLabels(db, await conversation("m1")), [{ id: "orders", name: "Orders", color: "#2563eb" }]);
});

test("list rows pick up a label keyed by the thread or the message id", async (t) => {
	const { db, addMessage } = await createFixture(t);
	addMessage("m1", null);
	await labels.applyFolderLabel(db, "support", "m1", "orders");
	const listed = await labels.labelsForRows(db, [{ id: "m1", mailboxId: "support", threadId: null }]);
	assert.deepEqual(listed.get("m1"), [{ id: "orders", name: "Orders", color: "#2563eb" }]);
	const other = await labels.labelsForRows(db, [{ id: "m1", mailboxId: "other", threadId: null }]);
	assert.equal(other.has("m1"), false);
});
