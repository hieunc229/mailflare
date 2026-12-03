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

test("the new codes are inserted before the old ones are deleted", async (t) => {
	const { env } = await seed(t);
	await app.issueRecoveryCodes(env, "u1");
	const batch = env.DB.batch.bind(env.DB);
	let order = [];
	env.DB.batch = async (statements) => {
		order = statements.map((statement) => statement.sql.trim().split(/\s+/)[0].toLowerCase());
		return batch(statements);
	};
	await app.issueRecoveryCodes(env, "u1");
	assert.deepEqual(order, ["insert", "delete"]);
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
	const batch = env.DB.batch.bind(env.DB);
	let release;
	let arrived;
	const gate = new Promise((resolve) => { release = resolve; });
	const olderArrived = new Promise((resolve) => { arrived = resolve; });
	let first = true;
	env.DB.batch = async (statements) => {
		// The older request stalls before touching the database until the newer one has finished.
		if (first) { first = false; arrived(); await gate; }
		return batch(statements);
	};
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
