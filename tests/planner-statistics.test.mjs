import assert from "node:assert/strict";
import test from "node:test";
import { loadApp, sharedMailboxSeed } from "./helpers/real-db.mjs";

// Without statistics SQLite walks the whole mailbox for lookups that have an index of their own
// (on D1 every row read is billed). The daily job gives the planner statistics; these tests pin
// what that buys and that it leaves the page and counts plans alone.
const { app, newDatabase } = await loadApp("planner-statistics", `
	export { refreshPlannerStatistics } from "./src/lib/scheduled/planner-statistics.ts";
	export { dailyJobs } from "./src/lib/scheduled/jobs.ts";
`);

const LOOKUPS = {
	thread: `SELECT id FROM messages WHERE mailbox_id = 'mb-team' AND thread_id = 't-1' LIMIT 1`,
	raw: `SELECT id FROM messages WHERE mailbox_id = 'mb-team' AND raw_r2_key = 'raw/1' LIMIT 1`,
	folderPage: `SELECT id FROM messages WHERE mailbox_id IN ('mb-team') AND status = 'received' AND folder_id IS NULL AND (user_id = 'admin' OR NOT private_draft) ORDER BY created_at DESC, id DESC LIMIT 50`,
	counts: `SELECT mailbox_id, folder_id, direction, status, "read", starred, snoozed_until, count(*) FROM messages WHERE mailbox_id = 'mb-team' AND (user_id = 'admin' OR NOT private_draft) GROUP BY 1, 2, 3, 4, 5, 6, 7`,
};

async function fixture(t) {
	const { env, sqlite } = await newDatabase(t, sharedMailboxSeed("full_access"));
	const statuses = ["archived", "archived", "archived", "archived", "sent", "trash", "received"];
	const values = Array.from({ length: 700 }, (_, i) => `('msg_${i}', 'admin', 'mb-team', 'inbound', 'a@example.com', 'team@example.com', '${statuses[i % statuses.length]}', 1, 0, 't-${Math.floor(i / 2)}', 'raw/${i}', ${1000 + i})`);
	sqlite.exec(`INSERT INTO messages (id, user_id, mailbox_id, direction, from_addr, to_addr, status, read, starred, thread_id, raw_r2_key, created_at) VALUES ${values.join(", ")};`);
	const plan = (sql) => sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map((row) => row.detail).join(" | ");
	return { env, sqlite, plan };
}

test("the daily job gives the planner statistics, and the lookups find their own index", async (t) => {
	const { env, sqlite, plan } = await fixture(t);
	// The problem being fixed: with no statistics, neither lookup uses the index that serves it.
	assert.doesNotMatch(plan(LOOKUPS.thread), /messages_thread_idx/);
	assert.doesNotMatch(plan(LOOKUPS.raw), /messages_raw_r2_key_idx/);
	const before = { folderPage: plan(LOOKUPS.folderPage), counts: plan(LOOKUPS.counts) };

	assert.equal(await app.refreshPlannerStatistics(env), true);
	assert.ok(sqlite.prepare("SELECT count(*) AS n FROM sqlite_stat1 WHERE tbl = 'messages'").get().n > 0);
	assert.match(plan(LOOKUPS.thread), /messages_thread_idx \(mailbox_id=\? AND thread_id=\?\)/);
	assert.match(plan(LOOKUPS.raw), /messages_raw_r2_key_idx \(raw_r2_key=\?\)/);
	assert.equal(plan(LOOKUPS.folderPage), before.folderPage);
	assert.equal(plan(LOOKUPS.counts), before.counts);
});

test("it is a daily job, skips other dialects and survives a database that refuses the pragma", async (t) => {
	const { env } = await fixture(t);
	assert.ok(app.dailyJobs(env, new Date()).some((job) => job.name === "Query planner statistics"));

	// An external database is recognised by `createDrizzle` and carries its dialect.
	let ran = 0;
	const postgres = { createDrizzle() {}, config: { dialect: "postgres" }, prepare: () => (ran++, { run: async () => ({}) }) };
	assert.equal(await app.refreshPlannerStatistics({ DB: postgres }), false);
	assert.equal(ran, 0, "PostgreSQL and MySQL keep their own statistics");

	const refusing = { prepare: () => ({ run: async () => { throw new Error("PRAGMA not allowed"); } }) };
	const warn = console.warn;
	console.warn = () => {};
	t.after(() => (console.warn = warn));
	assert.equal(await app.refreshPlannerStatistics({ DB: refusing }), false);
});
