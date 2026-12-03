import assert from "node:assert/strict";
import test, { after } from "node:test";
import { loadFixture } from "./helpers/fixtures.mjs";
import { loadApp } from "./helpers/real-db.mjs";

const { app, newDatabase } = await loadApp("recovery-codes-conflict", `
	export { issueRecoveryCodes, RecoveryCodesSupersededError } from "./src/lib/auth/recovery-codes.ts";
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
});

test("a confirm that loses to a concurrent confirm reports TOTP as already on and changes nothing", async (t) => {
	const { env, sqlite } = await newDatabase(t, seed);
	const code = await app.totp(SECRET);
	const stale = { id: "u1", totpSecret: SECRET, totpEnabled: false };
	const results = await Promise.all([app.confirmMfaEnrollment(env, stale, code), app.confirmMfaEnrollment(env, stale, code)]);
	assert.deepEqual(results.map((result) => result.ok).sort(), [false, true]);
	assert.match(results.find((result) => !result.ok).error, /already on/);
	const row = sqlite.prepare("SELECT totp_enabled AS e, totp_confirmed_at AS c FROM users WHERE id = 'u1'").get();
	assert.equal(row.e, 1);
	// Re-run the loser alone after the winner: it must not move the confirmation time or the step.
	const before = sqlite.prepare("SELECT totp_confirmed_at AS c, totp_last_step AS s FROM users WHERE id = 'u1'").get();
	await new Promise((resolve) => setTimeout(resolve, 5));
	assert.equal((await app.confirmMfaEnrollment(env, stale, code)).ok, false);
	assert.deepEqual(sqlite.prepare("SELECT totp_confirmed_at AS c, totp_last_step AS s FROM users WHERE id = 'u1'").get(), before);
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
after(() => { codesRoute.dispose(); confirmRoute.dispose(); delete globalThis.rcBumps; });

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
after(() => { ui.dispose(); delete globalThis.rcResponse; });

test("the UI shows the server's message on a 409", async () => {
	const { generateRecoveryCodes } = await ui.import();
	globalThis.rcResponse = Response.json({ error: "Recovery codes were reset by another request. Try again.", code: "recovery_codes_superseded" }, { status: 409 });
	await assert.rejects(generateRecoveryCodes("tok"), { message: "Recovery codes were reset by another request. Try again.", code: "recovery_codes_superseded" });
});

test("the UI does not parse a non-JSON error body", async () => {
	const { generateRecoveryCodes } = await ui.import();
	globalThis.rcResponse = new Response("<html>Internal Server Error</html>", { status: 500 });
	await assert.rejects(generateRecoveryCodes("tok"), { message: "Could not generate recovery codes" });
});
