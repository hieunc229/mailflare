import assert from "node:assert/strict";
import test from "node:test";
import { loadApp, sharedMailboxSeed } from "./helpers/real-db.mjs";

// On D1 every row a statement reads is billed, and a JMAP client polls. These tests pin the two
// things that keep an idle poll cheap: Email/get reads by primary key, and answers that only depend
// on the stored messages are reused while the JMAP state stands still. They also pin that neither
// changes what an account may see.
const { app, newDatabase } = await loadApp("jmap-row-reads", `
	export { emailGet, emailQuery, loadMessages } from "./packages/plugin-app-email/src/jmap/emails.ts";
	export { mailboxGet } from "./packages/plugin-app-email/src/jmap/mailboxes.ts";
	export { processRequest } from "./packages/plugin-app-email/src/jmap/processor.ts";
	export { resetStateCache } from "./packages/plugin-app-email/src/jmap/state-cache.ts";
	export { pruneJmapQueryCache } from "./packages/plugin-app-email/src/jmap/query-cache-store.ts";
`);

const TEAM = "mb-team";

/** A database with `count` received messages in the shared mailbox, and a log of every SELECT that reads `messages`. */
async function fixture(t, count = 30) {
	const { env, sqlite, db } = await newDatabase(t, sharedMailboxSeed("full_access"));
	const values = Array.from({ length: count }, (_, i) => `('msg_${String(i).padStart(3, "0")}', 'admin', '${TEAM}', 'inbound', 'a@example.com', 'team@example.com', 'received', 0, 0, ${1000 + i})`);
	sqlite.exec(`INSERT INTO messages (id, user_id, mailbox_id, direction, from_addr, to_addr, status, read, starred, created_at) VALUES ${values.join(", ")};`);
	const seen = [];
	const prepare = env.DB.prepare.bind(env.DB);
	env.DB.prepare = (sql) => {
		const statement = prepare(sql);
		const bind = statement.bind.bind(statement);
		statement.bind = (...params) => {
			if (/^select/i.test(sql) && /from "messages"/i.test(sql)) seen.push({ sql, params });
			return bind(...params);
		};
		return statement;
	};
	const plan = ({ sql, params }) => sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params).map((row) => row.detail).join(" | ");
	/** A new request: nothing memoized, as `handleJmapRequest` builds it. */
	const request = (userId = "delegate") => ({
		env,
		db,
		auth: { userId, email: `${userId}@example.com`, scopes: ["jmap"], mailboxIds: null, user: { id: userId, email: `${userId}@example.com`, role: userId === "admin" ? "admin" : "user" } },
		accountId: userId,
		origin: "http://test",
		createdIds: {},
	});
	const reads = async (run) => {
		seen.length = 0;
		const result = await run();
		return { result, statements: [...seen] };
	};
	/** A new isolate: the memory layer is empty, the stored answers are still in the database. */
	const newIsolate = () => app.resetStateCache(request());
	const storedRows = () => sqlite.prepare("SELECT count(*) AS n FROM jmap_query_cache").get().n;
	return { env, sqlite, request, reads, plan, newIsolate, storedRows };
}

const inbox = (list) => list.find((mailbox) => mailbox.id === `${TEAM}~inbox`);

test("Email/get reads rows by primary key, not by walking the mailbox", async (t) => {
	const { request, reads, plan } = await fixture(t);
	const { result, statements } = await reads(() => app.loadMessages(request(), ["msg_001", "msg_002", "msg_003"]));
	assert.deepEqual(result.map((row) => row.id).sort(), ["msg_001", "msg_002", "msg_003"]);
	assert.equal(statements.length, 1);
	assert.match(plan(statements[0]), /USING INDEX sqlite_autoindex_messages_1 \(id=\?\)/);
});

test("Email/get still hides other mailboxes and other users' drafts", async (t) => {
	const { sqlite, request } = await fixture(t);
	sqlite.exec(`
		INSERT INTO messages (id, user_id, mailbox_id, direction, from_addr, to_addr, status, read, starred, private_draft, created_at) VALUES
			('msg_private', 'admin', 'mb-admin', 'inbound', 'a@example.com', 'admin@example.com', 'received', 0, 0, 0, 5),
			('msg_their_draft', 'author', '${TEAM}', 'outbound', 'team@example.com', 'a@example.com', 'draft', 1, 0, 1, 6),
			('msg_my_draft', 'delegate', '${TEAM}', 'outbound', 'team@example.com', 'a@example.com', 'draft', 1, 0, 1, 7);
	`);
	const asked = ["msg_000", "msg_private", "msg_their_draft", "msg_my_draft", "msg_missing"];
	const result = await app.emailGet(request(), { ids: asked, properties: ["subject"] });
	assert.deepEqual(result.list.map((item) => item.id).sort(), ["msg_000", "msg_my_draft"]);
	assert.deepEqual([...result.notFound].sort(), ["msg_missing", "msg_private", "msg_their_draft"]);

	// A key limited to a mailbox the user can no longer reach sees nothing, not the user's own rows.
	const limited = request();
	limited.auth.mailboxIds = ["mb-gone"];
	assert.deepEqual(await app.loadMessages(limited, asked), []);
});

test("Mailbox/get counts once per state and recounts when a message changes", async (t) => {
	const { sqlite, request, reads } = await fixture(t);
	const first = await reads(() => app.mailboxGet(request(), {}));
	assert.equal(first.statements.length, 1, "the first poll scans messages");
	assert.equal(inbox(first.result.list).unreadEmails, 30);

	const second = await reads(() => app.mailboxGet(request(), {}));
	assert.equal(second.statements.length, 0, "an idle poll reads no message rows");
	assert.deepEqual(second.result.list, first.result.list);
	assert.equal(second.result.state, first.result.state);

	sqlite.exec(`UPDATE messages SET "read" = 1 WHERE id = 'msg_000'`);
	const third = await reads(() => app.mailboxGet(request(), {}));
	assert.equal(third.statements.length, 1, "a change moves the state and the counts are read again");
	assert.equal(inbox(third.result.list).unreadEmails, 29);
	assert.notEqual(third.result.state, first.result.state);
});

test("cached counts are per user: a draft's author counts it, a reader does not", async (t) => {
	const { sqlite, request } = await fixture(t);
	sqlite.exec(`
		INSERT INTO messages (id, user_id, mailbox_id, direction, from_addr, to_addr, status, read, starred, private_draft, created_at)
		VALUES ('msg_draft', 'author', '${TEAM}', 'outbound', 'team@example.com', 'a@example.com', 'draft', 1, 0, 1, 6);
	`);
	const drafts = (list) => list.find((mailbox) => mailbox.id === `${TEAM}~drafts`).totalEmails;
	assert.equal(drafts((await app.mailboxGet(request("author"), {})).list), 1);
	assert.equal(drafts((await app.mailboxGet(request("delegate"), {})).list), 0);
	assert.equal(drafts((await app.mailboxGet(request("author"), {})).list), 1);
});

test("a write and the read after it in one request never use the cache", async (t) => {
	const { request } = await fixture(t);
	await app.mailboxGet(request(), {});
	const response = await app.processRequest(request(), {
		using: [],
		methodCalls: [
			["Mailbox/get", {}, "a"],
			["Email/set", { update: { msg_000: { "keywords/$seen": true } } }, "b"],
			["Mailbox/get", {}, "c"],
		],
	});
	const [[, before], [setName, set], [, afterWrite]] = response.methodResponses;
	assert.equal(setName, "Email/set", JSON.stringify(set));
	assert.equal(inbox(before.list).unreadEmails, 30);
	assert.equal(inbox(afterWrite.list).unreadEmails, 29);
});

test("Email/query reuses a page and its total until the state moves", async (t) => {
	const { sqlite, request, reads } = await fixture(t);
	const args = { filter: { inMailbox: `${TEAM}~inbox` }, sort: [{ property: "receivedAt", isAscending: false }], limit: 5, calculateTotal: true };
	const first = await reads(() => app.emailQuery(request(), args));
	assert.equal(first.statements.length, 2, "total and page");
	assert.equal(first.result.total, 30);
	assert.deepEqual(first.result.ids, ["msg_029", "msg_028", "msg_027", "msg_026", "msg_025"]);

	const second = await reads(() => app.emailQuery(request(), args));
	assert.equal(second.statements.length, 0);
	assert.deepEqual(second.result.ids, first.result.ids);
	assert.equal(second.result.total, 30);

	const nextPage = await reads(() => app.emailQuery(request(), { ...args, position: 5 }));
	assert.equal(nextPage.statements.length, 1, "another page is another question; the total is shared");
	assert.deepEqual(nextPage.result.ids, ["msg_024", "msg_023", "msg_022", "msg_021", "msg_020"]);

	sqlite.exec(`INSERT INTO messages (id, user_id, mailbox_id, direction, from_addr, to_addr, status, read, starred, created_at) VALUES ('msg_new', 'admin', '${TEAM}', 'inbound', 'a@example.com', 'team@example.com', 'received', 0, 0, 9999)`);
	const third = await reads(() => app.emailQuery(request(), args));
	assert.equal(third.result.ids[0], "msg_new");
	assert.equal(third.result.total, 31);
});

test("Email/query with hasAttachment is never cached: attachments arrive without a message change", async (t) => {
	const { sqlite, request } = await fixture(t);
	const args = { filter: { inMailbox: `${TEAM}~inbox`, hasAttachment: true }, limit: 5 };
	assert.deepEqual((await app.emailQuery(request(), args)).ids, []);
	sqlite.exec(`INSERT INTO message_attachments (id, message_id, filename, content_type, size, disposition, r2_key, created_at) VALUES ('att_1', 'msg_004', 'a.txt', 'text/plain', 3, 'attachment', 'r2_1', 2)`);
	assert.deepEqual((await app.emailQuery(request(), args)).ids, ["msg_004"]);
});

test("each database has its own cache", async (t) => {
	const one = await fixture(t, 30);
	const two = await fixture(t, 4);
	// Same users, same mailbox ids and, with the same number of writes, the same state string.
	one.sqlite.exec("DELETE FROM jmap_changes");
	two.sqlite.exec("DELETE FROM jmap_changes");
	assert.equal(inbox((await app.mailboxGet(one.request(), {})).list).totalEmails, 30);
	assert.equal(inbox((await app.mailboxGet(two.request(), {})).list).totalEmails, 4);
});

test("a newest-first folder page comes off the index in order, ties included", async (t) => {
	const { sqlite, request, reads, plan } = await fixture(t);
	sqlite.exec(`UPDATE messages SET created_at = 5000 WHERE id IN ('msg_010', 'msg_011', 'msg_012')`);
	const args = { filter: { inMailbox: `${TEAM}~inbox` }, sort: [{ property: "receivedAt", isAscending: false }], limit: 5 };
	const newest = await reads(() => app.emailQuery(request(), args));
	assert.match(plan(newest.statements[0]), /messages_nav_cover_idx \(mailbox_id=\? AND status=\? AND folder_id=\?\)/);
	assert.doesNotMatch(plan(newest.statements[0]), /TEMP B-TREE/, "no sort step: the tie-break follows the index");
	assert.deepEqual(newest.result.ids, ["msg_012", "msg_011", "msg_010", "msg_029", "msg_028"]);

	// The default sort is newest first too, and an ascending sort keeps ascending ids.
	const byDefault = await app.emailQuery(request(), { filter: args.filter, limit: 5 });
	assert.deepEqual(byDefault.ids, newest.result.ids);
	const oldest = await app.emailQuery(request(), { filter: args.filter, sort: [{ property: "receivedAt", isAscending: true }], position: 27, limit: 3 });
	assert.deepEqual(oldest.ids, ["msg_010", "msg_011", "msg_012"]);
});

test("a new isolate answers from the stored cache without reading messages", async (t) => {
	const { request, reads, newIsolate, storedRows } = await fixture(t);
	const args = { filter: { inMailbox: `${TEAM}~inbox` }, limit: 5, calculateTotal: true };
	const counts = await app.mailboxGet(request(), {});
	const page = await app.emailQuery(request(), args);
	assert.equal(storedRows(), 3, "counts, total and page");

	newIsolate();
	const again = await reads(async () => ({ counts: await app.mailboxGet(request(), {}), page: await app.emailQuery(request(), args) }));
	assert.equal(again.statements.length, 0, "nothing read from messages");
	assert.deepEqual(again.result.counts.list, counts.list);
	assert.deepEqual(again.result.page.ids, page.ids);
	assert.equal(again.result.page.total, 30);
});

test("a change makes every isolate ask again, and the older rows are removed", async (t) => {
	const { sqlite, request, reads, newIsolate, storedRows } = await fixture(t);
	await app.mailboxGet(request(), {});
	await app.emailQuery(request(), { filter: { inMailbox: `${TEAM}~inbox` }, limit: 5 });
	assert.equal(storedRows(), 2);

	sqlite.exec(`UPDATE messages SET "read" = 1 WHERE id = 'msg_000'`);
	newIsolate();
	const after = await reads(() => app.mailboxGet(request(), {}));
	assert.equal(after.statements.length, 1, "the stored answer belongs to the old state");
	assert.equal(inbox(after.result.list).unreadEmails, 29);
	assert.equal(storedRows(), 1, "rows of the older sequence are gone");
});

test("stored answers are per user: a reader never gets the author's draft count", async (t) => {
	const { sqlite, request, newIsolate } = await fixture(t);
	sqlite.exec(`
		INSERT INTO messages (id, user_id, mailbox_id, direction, from_addr, to_addr, status, read, starred, private_draft, created_at)
		VALUES ('msg_draft', 'author', '${TEAM}', 'outbound', 'team@example.com', 'a@example.com', 'draft', 1, 0, 1, 6);
	`);
	const drafts = (list) => list.find((mailbox) => mailbox.id === `${TEAM}~drafts`).totalEmails;
	assert.equal(drafts((await app.mailboxGet(request("author"), {})).list), 1);
	newIsolate();
	assert.equal(drafts((await app.mailboxGet(request("delegate"), {})).list), 0);
	newIsolate();
	assert.equal(drafts((await app.mailboxGet(request("author"), {})).list), 1);
});

test("a stored answer past its expiry is asked again and replaced", async (t) => {
	const { sqlite, request, reads, newIsolate, storedRows } = await fixture(t);
	await app.mailboxGet(request(), {});
	sqlite.exec("UPDATE jmap_query_cache SET created_at = created_at - 7200");
	newIsolate();
	const stale = await reads(() => app.mailboxGet(request(), {}));
	assert.equal(stale.statements.length, 1);
	assert.equal(storedRows(), 1, "the expired row was replaced, not duplicated");
	newIsolate();
	assert.equal((await reads(() => app.mailboxGet(request(), {}))).statements.length, 0);
});

test("a database before the migration, or a damaged row, still answers", async (t) => {
	const damaged = await fixture(t);
	await app.mailboxGet(damaged.request(), {});
	damaged.sqlite.exec("UPDATE jmap_query_cache SET value = '{not json'");
	damaged.newIsolate();
	const warn = console.warn;
	console.warn = () => {};
	t.after(() => (console.warn = warn));
	assert.equal(inbox((await app.mailboxGet(damaged.request(), {})).list).totalEmails, 30);

	const old = await fixture(t);
	old.sqlite.exec("DROP TABLE jmap_query_cache");
	const first = await old.reads(() => app.mailboxGet(old.request(), {}));
	assert.equal(inbox(first.result.list).totalEmails, 30);
	assert.equal(first.statements.length, 1);
	// Memory still serves this isolate; a new one scans again, and nothing throws.
	assert.equal((await old.reads(() => app.mailboxGet(old.request(), {}))).statements.length, 0);
	old.newIsolate();
	assert.equal((await old.reads(() => app.mailboxGet(old.request(), {}))).statements.length, 1);
	await app.pruneJmapQueryCache(old.env);
});

test("the daily prune removes rows no newer sequence replaced", async (t) => {
	const { env, sqlite, request, storedRows } = await fixture(t);
	await app.mailboxGet(request(), {});
	await app.pruneJmapQueryCache(env);
	assert.equal(storedRows(), 1, "a fresh row stays");
	sqlite.exec("UPDATE jmap_query_cache SET created_at = created_at - 2 * 86400");
	await app.pruneJmapQueryCache(env);
	assert.equal(storedRows(), 0);
});
