import assert from "node:assert/strict";
import test, { after } from "node:test";
import { loadFixture } from "./helpers/fixtures.mjs";

const mocks = {
	"next/server": "export const NextResponse={json:(data,init)=>Response.json(data,init)};",
	"@/lib/cloudflare": "export function getEnv(){return {}}",
	"@/lib/api/auth": "export async function requireSessionUser(){return {user:{id:'u1',passwordHash:null,requireSecondFactor:false,totpEnabled:globalThis.secTotp},error:null}}",
	"@/lib/auth/password": "export function hasPasswordHash(){return false}",
	"@/lib/auth/recovery-codes": "export async function countUnusedRecoveryCodes(){return 8}",
	"@/lib/auth/webauthn/credentials": "export async function listPasskeys(){return []}",
};
const route = await loadFixture({ name: "security-recovery-count", entryPoint: "src/app/api/settings/security/route.ts", mocks });
after(() => { route.dispose(); delete globalThis.secTotp; });

test("recovery codes are counted only while TOTP is on", async () => {
	const { GET } = await route.import();
	globalThis.secTotp = false;
	assert.equal((await (await GET(new Request("https://mail.test/x"))).json()).recoveryCodesLeft, 0);
	globalThis.secTotp = true;
	assert.equal((await (await GET(new Request("https://mail.test/x"))).json()).recoveryCodesLeft, 8);
});
