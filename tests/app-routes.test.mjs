import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const directory = mkdtempSync(join(root, "node_modules", "mailflare-app-routes-"));
after(() => rmSync(directory, { recursive: true, force: true }));
await build({
	stdin: {
		contents: `
			export { SqliteDatabase } from "./server/runtime/sqlite-database.ts";
			export { applyMigrations } from "./server/runtime/migrate.ts";
			export { createSession } from "./src/lib/auth/session.ts";
			export * as appsRoute from "./src/app/api/apps/route.ts";
			export * as calendarRoute from "./packages/plugin-app-calendar/src/routes/calendar/events/route.ts";
			export * as bookingRoute from "./packages/plugin-app-booking/src/routes/booking/route.ts";
			export * as driveRoute from "./packages/plugin-app-drive/src/routes/drive/items/route.ts";
			export * as contactsRoute from "./packages/plugin-app-contacts/src/routes/contacts.ts";
			export * as pluginsRoute from "./src/app/api/plugins/route.ts";
			export { changePlugin } from "./src/lib/plugins/admin.ts";
			export { getSystemOverview } from "./src/lib/system/overview.ts";
		`,
		resolveDir: root,
		sourcefile: "app-routes-entry.ts",
	},
	outfile: join(directory, "entry.mjs"),
	bundle: true, platform: "node", format: "esm", target: "node24",
	tsconfig: join(root, "tsconfig.json"), packages: "external",
	alias: { "next/headers": "next/headers.js", "next/server": "next/server.js", "cloudflare:workers": "./server/runtime/cloudflare-workers.ts" },
	plugins: [{ name: "video-stub", setup: (b) => b.onResolve({ filter: /generated-video$/ }, () => ({ path: join(root, "tests/fixtures/call-providers.ts") })) }],
	logLevel: "silent",
});
const m = await import(pathToFileURL(join(directory, "entry.mjs")).href);

async function fixture(t, states = []) {
	const database = new m.SqliteDatabase(":memory:");
	t.after(() => database.db.close());
	await m.applyMigrations(database, join(root, "drizzle/migrations"));
	database.db.prepare("INSERT INTO users (id, email, password_hash, name, role, is_primary_admin, created_at) VALUES ('u1', 'u1@one.test', 'hash', 'U One', 'admin', 1, 1)").run();
	database.db.exec("INSERT INTO license_settings (id, instance_id, plan, state, features, updated_at) VALUES ('default', 'apps-test', 'team', 'active', '[]', 1)");
	for (const [id, enabled] of states) database.db.prepare("INSERT INTO plugin_states (plugin_id, enabled, updated_at) VALUES (?, ?, 1)").run(id, enabled ? 1 : 0);
	const env = { DB: database, MAILFLARE_RUNTIME: "node", CF_TOKEN: "test-only" };
	globalThis.__mailflareNodeEnv = env;
	t.after(() => { delete globalThis.__mailflareNodeEnv; });
	const headers = { Authorization: `Bearer ${await m.createSession(env, "u1")}`, "Content-Type": "application/json" };
	return { env, headers, get: (route, path) => route.GET(new Request(`https://mail.test${path}`, { headers })) };
}

test("on a fresh installation every existing app answers as it did", async (t) => {
	const { get } = await fixture(t);
	assert.notEqual((await get(m.calendarRoute, "/api/calendar/events")).status, 404);
	assert.notEqual((await get(m.driveRoute, "/api/drive/items")).status, 404);
	assert.notEqual((await get(m.bookingRoute, "/api/booking")).status, 404);
	assert.equal((await get(m.contactsRoute, "/api/contacts?mailboxId=none")).status, 404, "a missing mailbox, not a missing app");
	const body = await (await get(m.appsRoute, "/api/apps")).json();
	assert.deepEqual(body.apps.map((app) => app.id), ["app-email", "app-calendar", "app-booking", "app-drive", "app-contacts", "app-calls", "app-launcher"], "every app in the build is on");
});

test("an app that is off answers 404 and leaves the menu; others are untouched", async (t) => {
	const { get } = await fixture(t, [["app-drive", false]]);
	const drive = await get(m.driveRoute, "/api/drive/items");
	assert.equal(drive.status, 404);
	assert.deepEqual(await drive.json(), { error: "This app is not available" });
	assert.notEqual((await get(m.calendarRoute, "/api/calendar/events")).status, 404);
	assert.deepEqual((await (await get(m.appsRoute, "/api/apps")).json()).apps.map((app) => app.id), ["app-email", "app-calendar", "app-booking", "app-contacts", "app-calls", "app-launcher"]);
});

test("Booking only uses Calendar: with Calendar off Booking stays on and the Calendar routes disappear", async (t) => {
	const { get } = await fixture(t, [["app-calendar", false]]);
	assert.equal((await get(m.calendarRoute, "/api/calendar/events")).status, 404);
	assert.notEqual((await get(m.bookingRoute, "/api/booking")).status, 404, "Booking is still on");
	assert.deepEqual((await (await get(m.appsRoute, "/api/apps")).json()).apps.map((app) => app.id), ["app-email", "app-booking", "app-drive", "app-contacts", "app-calls", "app-launcher"]);
});

test("the admin can turn an app off and on; only the last app and things others need stay", async (t) => {
	const { env } = await fixture(t);
	const actor = { userId: "u1", surface: "test" };
	await m.changePlugin(env, actor, "app-calendar", "disable");
	await m.changePlugin(env, actor, "app-calendar", "enable");
	await assert.rejects(m.changePlugin(env, actor, "email-resend", "disable"), /Connectors cannot be turned off/);
	// Tracking needs the Email app.
	await m.changePlugin(env, actor, "email-tracking", "enable");
	await assert.rejects(m.changePlugin(env, actor, "app-email", "disable"), /needs this plugin/);
	await m.changePlugin(env, actor, "email-tracking", "disable");
	// The other plugins that need Email go first.
	for (const id of ["email-client", "email-notes", "email-unified-inbox"]) await m.changePlugin(env, actor, id, "disable");
	// Email is an app like the others: it can go while another app stays on, but never the last one.
	for (const id of ["app-drive", "app-contacts", "app-calendar", "app-booking", "app-calls"]) await m.changePlugin(env, actor, id, "disable");
	await assert.rejects(m.changePlugin(env, actor, "app-email", "disable"), /at least one app/i);
});

test("an app in the build is on until an admin switches it off", async (t) => {
	const { env, get } = await fixture(t);
	const actor = { userId: "u1", surface: "test" };
	const ids = async () => (await (await get(m.pluginsRoute, "/api/plugins")).json()).enabled;
	assert.ok((await ids()).includes("app-calls"));
	await m.changePlugin(env, actor, "app-calls", "disable");
	assert.ok(!(await ids()).includes("app-calls"));
});

test("the system overview lists every item with its status and versions", async (t) => {
	const { env } = await fixture(t);
	const overview = await m.getSystemOverview(env);
	assert.equal(overview.systemVersion, JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version);
	const email = overview.items.find((item) => item.id === "app-email");
	assert.equal(email.kind, "app");
	assert.equal(email.enabled, true);
	assert.equal(overview.items.find((item) => item.id === "app-calls").enabled, true);
	assert.ok(overview.items.every((item) => item.compatibility.ok), "the real packages work together");
	assert.ok(overview.system.checks.some((check) => check.id === "system-mail"));
	assert.ok(overview.system.checks.some((check) => check.id === "migrations"));
});
