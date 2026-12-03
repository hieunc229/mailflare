import assert from "node:assert/strict";
import test, { after } from "node:test";
import { loadFixture } from "./helpers/fixtures.mjs";
import { loadApp } from "./helpers/real-db.mjs";

const { app, newDatabase } = await loadApp("recovery-codes-conflict", `
	export { issueRecoveryCodes, consumeRecoveryCode, RecoveryCodesSupersededError } from "./src/lib/auth/recovery-codes.ts";
	export { confirmMfaEnrollment } from "./src/lib/auth/mfa.ts";
	export { totp } from "./src/lib/auth/totp.ts";
`);

const SECRET = "JBSWY3DPEHPK3PXP";
const seed = `INSERT INTO users (id, email, password_hash, name, role, created_at, totp_secret, totp_enabled, require_second_factor) VALUES ('u1', 'u1@example.com', 'x', 'U', 'user', 1, '${SECRET}', 0, 0);`;

/** Another request's newer set lands right after this request deletes the older sets. */
function loseRace(env, sqlite) {
	const prepare = env.DB.prepare.bind(env.DB);
	let raced = false;
	const wrap = (statement, sql) => new Proxy(statement, {
		get(target, prop) {
			if (prop === "bind") return (...values) => wrap(target.bind(...values), sql);
			if (prop === "all" || prop === "run") {
				return async (...args) => {
					const result = await target[prop](...args);
					if (!raced && /^\s*delete/i.test(sql)) {
						raced = true;
						sqlite.exec("INSERT INTO mfa_recovery_codes (id, user_id, code_hash, created_at) VALUES ('rcs_999999999999999ffffffffffffffff_0', 'u1', 'h', 1)");
					}
					return result;
				};
			}
			const value = target[prop];
			return typeof value === "function" ? value.bind(target) : value;
		},
	});
	env.DB.prepare = (sql) => wrap(prepare(sql), sql);
}

test("losing the reset race throws a typed error", async (t) => {
	const { env, sqlite } = await newDatabase(t, seed);
	loseRace(env, sqlite);
	await assert.rejects(app.issueRecoveryCodes(env, "u1"), app.RecoveryCodesSupersededError);
});

test("confirming enrolment never leaves TOTP on without codes", async (t) => {
	const { env, sqlite } = await newDatabase(t, seed);
	loseRace(env, sqlite);
	const code = await app.totp(SECRET);
	await assert.rejects(app.confirmMfaEnrollment(env, { id: "u1", totpSecret: SECRET, totpEnabled: false }, code), app.RecoveryCodesSupersededError);
	assert.equal(sqlite.prepare("SELECT totp_enabled AS e FROM users WHERE id = 'u1'").get().e, 0);
	// The claim is released, otherwise the enrolment is stuck and every retry reports a false "already on".
	assert.equal(sqlite.prepare("SELECT totp_last_step AS s FROM users WHERE id = 'u1'").get().s, null);
	sqlite.exec("DELETE FROM mfa_recovery_codes"); // the simulated racer's set would supersede any retry
	const retry = await app.confirmMfaEnrollment(env, { id: "u1", totpSecret: SECRET, totpEnabled: false }, code);
	assert.equal(retry.ok, true);
	assert.equal(sqlite.prepare("SELECT totp_enabled AS e FROM users WHERE id = 'u1'").get().e, 1);
});

test("a stale claim on a disabled account reports a changed enrolment, not already on", async (t) => {
	const { env, sqlite } = await newDatabase(t, seed);
	sqlite.exec("UPDATE users SET totp_last_step = 1 WHERE id = 'u1'");
	const result = await app.confirmMfaEnrollment(env, { id: "u1", totpSecret: SECRET, totpEnabled: false }, await app.totp(SECRET));
	assert.equal(result.ok, false);
	assert.equal(result.reason, "enrollment_changed");
});

test("a re-enrol between the claim and the enable reports a changed enrolment", async (t) => {
	const { env, sqlite } = await newDatabase(t, seed);
	const prepare = env.DB.prepare.bind(env.DB);
	const wrap = (statement, sql) => new Proxy(statement, {
		get(target, prop) {
			if (prop === "bind") return (...values) => wrap(target.bind(...values), sql);
			if (["all", "run", "raw", "first"].includes(prop) && /^\s*update\s+"?users"?\s+set.*totp_confirmed_at/is.test(sql)) {
				return async (...args) => {
					sqlite.exec("UPDATE users SET totp_last_step = NULL WHERE id = 'u1'");
					return target[prop](...args);
				};
			}
			const value = target[prop];
			return typeof value === "function" ? value.bind(target) : value;
		},
	});
	env.DB.prepare = (sql) => wrap(prepare(sql), sql);
	const result = await app.confirmMfaEnrollment(env, { id: "u1", totpSecret: SECRET, totpEnabled: false }, await app.totp(SECRET));
	assert.equal(result.ok, false);
	assert.equal(result.reason, "enrollment_changed");
});

test("a confirm that loses to a concurrent confirm reports TOTP as already on and changes nothing", async (t) => {
	const { env, sqlite } = await newDatabase(t, seed);
	const code = await app.totp(SECRET);
	const stale = { id: "u1", totpSecret: SECRET, totpEnabled: false };
	const results = await Promise.all([app.confirmMfaEnrollment(env, stale, code), app.confirmMfaEnrollment(env, stale, code)]);
	assert.deepEqual(results.map((result) => result.ok).sort(), [false, true]);
	// While the winner is still in flight the loser cannot tell; once it has finished it must say "already on" (below).
	assert.ok(["already_on", "enrollment_changed"].includes(results.find((result) => !result.ok).reason));
	const row = sqlite.prepare("SELECT totp_enabled AS e, totp_confirmed_at AS c FROM users WHERE id = 'u1'").get();
	assert.equal(row.e, 1);
	// Re-run the loser alone after the winner: it must not move the confirmation time or the step.
	const before = sqlite.prepare("SELECT totp_confirmed_at AS c, totp_last_step AS s FROM users WHERE id = 'u1'").get();
	await new Promise((resolve) => setTimeout(resolve, 5));
	const late = await app.confirmMfaEnrollment(env, stale, code);
	assert.equal(late.ok, false);
	assert.equal(late.reason, "already_on");
	assert.deepEqual(sqlite.prepare("SELECT totp_confirmed_at AS c, totp_last_step AS s FROM users WHERE id = 'u1'").get(), before);
});

test("two concurrent confirms show the winner codes that work", async (t) => {
	const { env } = await newDatabase(t, seed);
	// Request A reaches the enabling statement and stalls; B runs start to end meanwhile, then A enables.
	let aArrived;
	const arrived = new Promise((resolve) => { aArrived = resolve; });
	let bArrived;
	const bAtEnable = new Promise((resolve) => { bArrived = resolve; });
	let aFinished;
	const aDone = new Promise((resolve) => { aFinished = resolve; });
	let bSettled;
	const bOver = new Promise((resolve) => { bSettled = resolve; });
	let enables = 0;
	const prepare = env.DB.prepare.bind(env.DB);
	const wrap = (statement, sql) => new Proxy(statement, {
		get(target, prop) {
			if (prop === "bind") return (...values) => wrap(target.bind(...values), sql);
			if (["all", "run", "raw", "first"].includes(prop)) {
				return async (...args) => {
					const enabling = /^\s*update\s+"?users"?\s+set.*totp_confirmed_at/is.test(sql);
					const mine = enabling ? (enables += 1) : 0;
					if (mine === 1) { aArrived(); await Promise.race([bAtEnable, bOver]); }
					if (mine === 2) { bArrived(); await aDone; }
					const result = await target[prop](...args);
					if (mine === 1) aFinished();
					return result;
				};
			}
			const value = target[prop];
			return typeof value === "function" ? value.bind(target) : value;
		},
	});
	env.DB.prepare = (sql) => wrap(prepare(sql), sql);
	const code = await app.totp(SECRET);
	const stale = { id: "u1", totpSecret: SECRET, totpEnabled: false };
	const a = app.confirmMfaEnrollment(env, stale, code);
	const b = arrived.then(() => app.confirmMfaEnrollment(env, stale, code));
	b.then(bSettled, bSettled);
	const results = await Promise.allSettled([a, b]);
	const won = results.filter((result) => result.status === "fulfilled" && result.value.ok);
	assert.equal(won.length, 1);
	assert.equal(await app.consumeRecoveryCode(env, "u1", won[0].value.recoveryCodes[0]), true);
});

const mocks = {
	"next/server": "export const NextResponse={json:(data,init)=>Response.json(data,init)};",
	"@/db": "export function getDb(){return {}}",
	"@/lib/cloudflare": "export function getEnv(){return {}}",
	"@/lib/api/auth": "export async function requireSessionUser(){return {user:{id:'u1',totpEnabled:true},error:null}}",
	"@/lib/http/request": "export async function readJsonBody(){return {stepUpToken:'12345678',code:'123456'}}",
	"@/lib/auth/session": "export function getSessionTokenFromRequestHeaders(){return 's'}",
	"@/lib/auth/webauthn/authorize": "export async function authorizeSecurityChange(){return true}",
	"@/lib/auth/webauthn/grants": "export async function bumpSecurityVersion(){globalThis.rcBumps++}",
	"@/lib/auth/recovery-codes": "export class RecoveryCodesSupersededError extends Error {} export async function issueRecoveryCodes(){throw new RecoveryCodesSupersededError('Recovery codes were reset by another request. Try again.')}",
	"@/lib/auth/mfa": "import { RecoveryCodesSupersededError } from '@/lib/auth/recovery-codes'; export async function confirmMfaEnrollment(){throw new RecoveryCodesSupersededError('x')}",
};
const codesRoute = await loadFixture({ name: "rc-conflict-codes", entryPoint: "src/app/api/settings/mfa/recovery-codes/route.ts", mocks });
const confirmRoute = await loadFixture({ name: "rc-conflict-confirm", entryPoint: "src/app/api/settings/mfa/confirm/route.ts", mocks });
const alreadyOnRoute = await loadFixture({
	name: "rc-conflict-already-on",
	entryPoint: "src/app/api/settings/mfa/confirm/route.ts",
	mocks: { ...mocks, "@/lib/auth/mfa": "export async function confirmMfaEnrollment(){return {ok:false,reason:'already_on',error:'x'}}" },
});
after(() => { codesRoute.dispose(); confirmRoute.dispose(); alreadyOnRoute.dispose(); delete globalThis.rcBumps; });

test("confirm route tells the loser of a confirm race TOTP is already on, not that its code was wrong", async () => {
	globalThis.rcBumps = 0;
	const { POST } = await alreadyOnRoute.import();
	const res = await POST(new Request("https://mail.test/x", { method: "POST" }));
	assert.equal(res.status, 409);
	assert.equal((await res.json()).code, "mfa_already_on");
	assert.equal(globalThis.rcBumps, 0);
});

const changedRoute = await loadFixture({
	name: "rc-conflict-changed",
	entryPoint: "src/app/api/settings/mfa/confirm/route.ts",
	mocks: { ...mocks, "@/lib/auth/mfa": "export async function confirmMfaEnrollment(){return {ok:false,reason:'enrollment_changed',error:'x'}}" },
});
after(() => changedRoute.dispose());

test("confirm route tells a changed enrolment to start setup again", async () => {
	globalThis.rcBumps = 0;
	const { POST } = await changedRoute.import();
	const res = await POST(new Request("https://mail.test/x", { method: "POST" }));
	assert.equal(res.status, 409);
	assert.equal((await res.json()).code, "mfa_enrollment_changed");
	assert.equal(globalThis.rcBumps, 0);
});

for (const [name, fixture] of [["recovery-codes", codesRoute], ["confirm", confirmRoute]]) {
	test(`${name} route answers a lost race with a 409 JSON error`, async () => {
		globalThis.rcBumps = 0;
		const { POST } = await fixture.import();
		const res = await POST(new Request("https://mail.test/x", { method: "POST" }));
		assert.equal(res.status, 409);
		assert.equal((await res.json()).error, "Recovery codes were reset by another request. Try again.");
		assert.equal(globalThis.rcBumps, 0);
	});
}

const ui = await loadFixture({
	name: "rc-conflict-ui",
	entryPoint: "src/components/settings/passkey-settings-utils.ts",
	mocks: {
		"@/lib/auth/client": "export async function authFetch(){return globalThis.rcResponse}",
		"@simplewebauthn/browser": "export const startAuthentication=()=>{};export const startRegistration=()=>{};",
	},
});
const settingsUi = await loadFixture({
	name: "rc-conflict-settings-ui",
	entryPoint: "src/components/settings/utils.ts",
	mocks: { "@/lib/auth/client": "export async function authFetch(){return globalThis.rcResponse} export function getClientSessionToken(){return null}", "@/components/mailbox-provider-utils": "export function clearMailboxesCache(){}" },
});
after(() => { ui.dispose(); settingsUi.dispose(); delete globalThis.rcResponse; });

test("the UI shows the server's message on a 409", async () => {
	const { generateRecoveryCodes } = await ui.import();
	globalThis.rcResponse = Response.json({ error: "Recovery codes were reset by another request. Try again.", code: "recovery_codes_superseded" }, { status: 409 });
	await assert.rejects(generateRecoveryCodes("tok"), { message: "Recovery codes were reset by another request. Try again.", code: "recovery_codes_superseded" });
});

test("the confirm UI helper does not parse a non-JSON error body", async () => {
	const { confirmMfaEnrollment } = await settingsUi.import();
	globalThis.rcResponse = new Response("<html>Internal Server Error</html>", { status: 500 });
	await assert.rejects(confirmMfaEnrollment("123456"), { message: "Could not confirm the code" });
});

test("the UI does not parse a non-JSON error body", async () => {
	const { generateRecoveryCodes } = await ui.import();
	globalThis.rcResponse = new Response("<html>Internal Server Error</html>", { status: 500 });
	await assert.rejects(generateRecoveryCodes("tok"), { message: "Could not generate recovery codes" });
});
