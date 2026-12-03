import assert from "node:assert/strict";
import test from "node:test";
import { loadApp } from "./helpers/real-db.mjs";

const { app, newDatabase } = await loadApp("recovery-codes-atomic", `
	export { issueRecoveryCodes, consumeRecoveryCode, countUnusedRecoveryCodes } from "./src/lib/auth/recovery-codes.ts";
`);

const seed = (t) => newDatabase(t, "INSERT INTO users (id, email, password_hash, name, role, created_at) VALUES ('u1', 'u1@example.com', 'x', 'U', 'user', 1);");

test("a failed re-issue keeps the user's existing codes", async (t) => {
	const { env, sqlite } = await seed(t);
	const [oldCode] = await app.issueRecoveryCodes(env, "u1");
	sqlite.exec("CREATE TRIGGER block_recovery_insert BEFORE INSERT ON mfa_recovery_codes BEGIN SELECT RAISE(ABORT, 'insert failed'); END;");
	await assert.rejects(app.issueRecoveryCodes(env, "u1"));
	assert.equal(await app.countUnusedRecoveryCodes(env, "u1"), 8);
	assert.equal(await app.consumeRecoveryCode(env, "u1", oldCode), true);
});

test("re-issuing replaces the whole set", async (t) => {
	const { env } = await seed(t);
	const [first] = await app.issueRecoveryCodes(env, "u1");
	const second = await app.issueRecoveryCodes(env, "u1");
	assert.equal(second.length, 8);
	assert.equal(await app.countUnusedRecoveryCodes(env, "u1"), 8);
	assert.equal(await app.consumeRecoveryCode(env, "u1", first), false);
});

test("on a driver whose batch is not atomic, a failed insert still leaves the old codes", async (t) => {
	const { env, sqlite } = await seed(t);
	const [oldCode] = await app.issueRecoveryCodes(env, "u1");
	// Neon HTTP runs batch statements one by one without a transaction.
	env.DB.batch = async (statements) => {
		const results = [];
		for (const statement of statements) results.push(await statement.all());
		return results;
	};
	sqlite.exec("CREATE TRIGGER block_recovery_insert BEFORE INSERT ON mfa_recovery_codes BEGIN SELECT RAISE(ABORT, 'insert failed'); END;");
	await assert.rejects(app.issueRecoveryCodes(env, "u1"));
	assert.equal(await app.countUnusedRecoveryCodes(env, "u1"), 8);
	assert.equal(await app.consumeRecoveryCode(env, "u1", oldCode), true);
});

/** Wrap env.DB so `beforeRun(verb)` may stall a statement; `onRun(verb)` runs after it executed and may throw (a lost response). */
function spyOnStatements(env, onRun, beforeRun) {
	const prepare = env.DB.prepare.bind(env.DB);
	const wrap = (statement, sql) => new Proxy(statement, {
		get(target, prop) {
			if (prop === "bind") return (...values) => wrap(target.bind(...values), sql);
			if (["all", "run", "raw", "first"].includes(prop)) {
				return async (...args) => {
					await beforeRun?.(sql.trim().split(/\s+/)[0].toLowerCase());
					const result = await target[prop](...args);
					onRun(sql.trim().split(/\s+/)[0].toLowerCase());
					return result;
				};
			}
			const value = target[prop];
			return typeof value === "function" ? value.bind(target) : value;
		},
	});
	env.DB.prepare = (sql) => wrap(prepare(sql), sql);
}

test("the new codes are inserted, then the old ones deleted, as plain statements outside a batch", async (t) => {
	const { env } = await seed(t);
	await app.issueRecoveryCodes(env, "u1");
	let batches = 0;
	const batch = env.DB.batch.bind(env.DB);
	env.DB.batch = async (statements) => { batches += 1; return batch(statements); };
	const order = [];
	spyOnStatements(env, (verb) => order.push(verb));
	await app.issueRecoveryCodes(env, "u1");
	assert.equal(batches, 0, "a pg transaction would hide each reset's rows from the other");
	assert.deepEqual(order, ["insert", "delete", "select"]);
});

test("two resets whose batches hide uncommitted rows still leave exactly one valid set", async (t) => {
	const { env } = await seed(t);
	const batch = env.DB.batch.bind(env.DB);
	// READ COMMITTED transaction: the second reset deletes before the first one's rows are
	// committed, and its own insert only becomes visible at commit, after the first one finished.
	let calls = 0;
	let deleteRan;
	const deleted = new Promise((resolve) => { deleteRan = resolve; });
	let firstDone;
	const first = new Promise((resolve) => { firstDone = resolve; });
	env.DB.batch = async (statements) => {
		calls += 1;
		if (calls === 1) { await deleted; return batch(statements); }
		const [insert, remove] = statements;
		const removed = await remove.all();
		deleteRan();
		await first;
		return [await insert.all(), removed];
	};
	const a = app.issueRecoveryCodes(env, "u1");
	a.then(firstDone, firstDone);
	const b = app.issueRecoveryCodes(env, "u1");
	const settled = await Promise.allSettled([a, b]);
	await assertOneValidSet(app, env, settled);
});

test("a delete of the older sets that ran but lost its response keeps the new set", async (t) => {
	const { env, sqlite } = await seed(t);
	await app.issueRecoveryCodes(env, "u1");
	const before = new Set(sqlite.prepare("SELECT id FROM mfa_recovery_codes").all().map((row) => row.id));
	let deletes = 0;
	spyOnStatements(env, (verb) => { if (verb === "delete" && (deletes += 1) === 1) throw new Error("response lost"); });
	await assert.rejects(app.issueRecoveryCodes(env, "u1"), (error) => error.cause?.message === "response lost");
	const after = sqlite.prepare("SELECT id FROM mfa_recovery_codes").all().map((row) => row.id);
	assert.equal(after.length, 8, "the new set survives, TOTP is not left without codes");
	assert.ok(after.every((id) => !before.has(id)));
});

const yieldTurn = () => new Promise((resolve) => setImmediate(resolve));
/** Neon HTTP: statements run one by one with no transaction, and other requests run between them. */
function interleavingBatch(env) {
	env.DB.batch = async (statements) => {
		const results = [];
		for (const statement of statements) {
			await yieldTurn();
			results.push(await statement.all());
		}
		return results;
	};
}

async function assertOneValidSet(app, env, settled) {
	const fulfilled = settled.filter((result) => result.status === "fulfilled").map((result) => result.value);
	assert.ok(fulfilled.length >= 1, "at least one reset succeeds");
	assert.equal(await app.countUnusedRecoveryCodes(env, "u1"), 8);
	let valid = 0;
	for (const codes of fulfilled) if (await app.consumeRecoveryCode(env, "u1", codes[0])) valid += 1;
	assert.equal(valid, 1, "exactly one of the returned sets works");
}

test("two overlapping resets leave exactly one valid set", async (t) => {
	const { env } = await seed(t);
	await app.issueRecoveryCodes(env, "u1");
	interleavingBatch(env);
	const settled = await Promise.allSettled([app.issueRecoveryCodes(env, "u1"), app.issueRecoveryCodes(env, "u1")]);
	await assertOneValidSet(app, env, settled);
});

test("three overlapping resets leave exactly one valid set", async (t) => {
	const { env } = await seed(t);
	interleavingBatch(env);
	const settled = await Promise.allSettled([1, 2, 3].map(() => app.issueRecoveryCodes(env, "u1")));
	await assertOneValidSet(app, env, settled);
});

test("a reset that finishes after a newer one does not replace it", async (t) => {
	const { env } = await seed(t);
	let release;
	let arrived;
	const gate = new Promise((resolve) => { release = resolve; });
	const olderArrived = new Promise((resolve) => { arrived = resolve; });
	let first = true;
	// The older request stalls before touching the database until the newer one has finished.
	spyOnStatements(env, () => {}, async () => {
		if (first) { first = false; arrived(); await gate; }
	});
	const older = app.issueRecoveryCodes(env, "u1");
	await olderArrived;
	const newer = await app.issueRecoveryCodes(env, "u1");
	release();
	await assert.rejects(older, /reset by another request/);
	assert.equal(await app.countUnusedRecoveryCodes(env, "u1"), 8);
	assert.equal(await app.consumeRecoveryCode(env, "u1", newer[0]), true);
});

test("codes issued before sets were ordered are replaced", async (t) => {
	const { env, sqlite } = await seed(t);
	sqlite.exec("INSERT INTO mfa_recovery_codes (id, user_id, code_hash, created_at) VALUES ('rc_legacy1', 'u1', 'h1', 1), ('rc_zlegacy2', 'u1', 'h2', 1);");
	await app.issueRecoveryCodes(env, "u1");
	assert.equal(await app.countUnusedRecoveryCodes(env, "u1"), 8);
});
