import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = mkdtempSync(join(root, "tests", ".tmp-domain-force-route-"));
after(() => rmSync(outDir, { recursive: true, force: true }));
const mocks = {
	"next/server": "export const NextResponse = { json: (body, init) => Response.json(body, init) }",
	"drizzle-orm": "export const eq=()=>({})",
	"@/db": "export const getDb=()=>({})",
	"@/db/schema": "export const domains={}",
	"@/lib/cloudflare": "export const getEnv=()=>({})",
	"@/lib/auth/cookies": "export async function requireUser(){return globalThis.__user}",
	"@/lib/auth/origin": "export const hasValidSessionMutationOrigin=()=>true",
	"@/lib/deliverability/mta-sts-block-response": "export async function mtaStsBlockedResponse(){return null}",
	"@/lib/domains/dns-view": "export const getDomainDnsView=async()=>({});export const isDomainDnsReady=async()=>true;export const markDomainDnsReady=async()=>{}",
	"@/lib/domains/service": "export const dnsSkippedUpdate=()=>({});export const getDomainForUser=async()=>({id:'d1',hostname:'example.com'})",
	"./deletion": "export class DomainDeletionError extends Error{};export async function scheduleDomainDeletion(env,domain,plan){globalThis.__calls.push(plan);return new Date('2026-01-08T00:00:00.000Z')}",
};
const names = Object.keys(mocks).map((name) => name.replace(/[/.-]/g, "\\$&")).join("|");
await build({
	entryPoints: [join(root, "src/app/api/domains/[id]/route.ts")], outfile: join(outDir, "route.mjs"), bundle: true, platform: "node", format: "esm", packages: "external", alias: { "@": join(root, "src") }, logLevel: "silent",
	plugins: [{ name: "mock-deps", setup(builder) {
		builder.onResolve({ filter: new RegExp(`^(${names})$`) }, (args) => ({ path: args.path, namespace: "mock" }));
		builder.onLoad({ filter: /.*/, namespace: "mock" }, (args) => ({ contents: mocks[args.path], loader: "js" }));
	} }],
});
const { DELETE } = await import(pathToFileURL(join(outDir, "route.mjs")).href);
const del = (body) => DELETE(new Request("http://localhost/api/domains/d1", { method: "DELETE", body: body === undefined ? undefined : JSON.stringify(body) }), { params: Promise.resolve({ id: "d1" }) });
const admin = { id: "u1", role: "admin", isPrimaryAdmin: true, canManageDomains: true };

test("a forced delete is for admins who can manage domains: others get 403 and nothing runs", async () => {
	globalThis.__calls = [];
	for (const user of [{ id: "u2", role: "user", isPrimaryAdmin: false, canManageDomains: false }, { id: "u3", role: "admin", isPrimaryAdmin: false, canManageDomains: false }]) {
		globalThis.__user = user;
		assert.equal((await del({ force: true, confirm: "example.com" })).status, 403);
	}
	assert.deepEqual(globalThis.__calls, []);
});

test("force needs the typed confirmation; the choices and force reach the schedule; a plain delete is not forced", async () => {
	globalThis.__user = admin;
	globalThis.__calls = [];
	assert.equal((await del({ force: true, confirm: "nope" })).status, 400);
	assert.equal((await del({ force: true })).status, 400);
	assert.deepEqual(globalThis.__calls, []);
	const mailboxes = { m1: { action: "delete" }, m2: { action: "move", domainId: "d2" } };
	const forced = await del({ force: true, confirm: "example.com", mailboxes });
	assert.equal(forced.status, 200);
	assert.deepEqual(await forced.json(), { ok: true, deleteAfter: "2026-01-08T00:00:00.000Z" });
	assert.deepEqual(globalThis.__calls, [{ mailboxes, force: true }]);
	for (const body of [undefined, {}, { force: "yes", confirm: "example.com" }]) {
		globalThis.__calls = [];
		assert.equal((await del(body)).status, 200);
		assert.deepEqual(globalThis.__calls, [{ mailboxes: {}, force: false }]);
	}
});
