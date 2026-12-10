import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const directory = mkdtempSync(join(root, "node_modules", "mailflare-app-registers-"));
after(() => rmSync(directory, { recursive: true, force: true }));
await build({
	stdin: {
		contents: `
			export { SqliteDatabase } from "./server/runtime/sqlite-database.ts";
			export { applyMigrations } from "./server/runtime/migrate.ts";
			export { plugins } from "./src/plugins/generated.ts";
			export { emitAccountEvent, runAppJobs, getService, listCleanupFailures } from "./src/lib/apps/registers.ts";
			export { transferAccountData } from "./src/lib/accounts/deletion.ts";
			export { activeTools, registerPluginMcpTools } from "./src/lib/tools/registry.ts";
			export { loadDavArea } from "./src/lib/dav/area.ts";
			export { availableBookingSlots } from "./packages/plugin-app-booking/src/system/lib/booking/availability.ts";
		`,
		resolveDir: root,
		sourcefile: "app-registers-entry.ts",
	},
	outfile: join(directory, "entry.mjs"),
	bundle: true, platform: "node", format: "esm", target: "node24",
	tsconfig: join(root, "tsconfig.json"), packages: "external",
	alias: { "next/headers": "next/headers.js", "next/server": "next/server.js", "cloudflare:workers": "./server/runtime/cloudflare-workers.ts" },
	plugins: [{ name: "video-stub", setup: (b) => b.onResolve({ filter: /generated-video$/ }, () => ({ path: join(root, "tests/fixtures/video-providers.ts") })) }],
	logLevel: "silent",
});
const m = await import(pathToFileURL(join(directory, "entry.mjs")).href);
const plugin = (id) => m.plugins.find((item) => item.id === id);
const entry = (id, register, entryId) => plugin(id).registers[register].find((item) => item.id === entryId);

async function fixture(t, off = []) {
	const database = new m.SqliteDatabase(":memory:");
	t.after(() => database.db.close());
	await m.applyMigrations(database, join(root, "drizzle/migrations"));
	database.db.exec("INSERT INTO users (id, email, password_hash, name, role, created_at) VALUES ('u1', 'u1@one.test', 'hash', 'U One', 'user', 1), ('u2', 'u2@one.test', 'hash', 'U Two', 'user', 1)");
	for (const id of off) database.db.prepare("INSERT INTO plugin_states (plugin_id, enabled, updated_at) VALUES (?, 0, 1)").run(id);
	const env = { DB: database, MAILFLARE_RUNTIME: "node" };
	globalThis.__mailflareNodeEnv = env;
	t.after(() => { delete globalThis.__mailflareNodeEnv; });
	return { env, database };
}

/** Replaces a registered handler for one test. */
function swap(t, holder, key, replacement) {
	const original = holder[key];
	holder[key] = replacement;
	t.after(() => { holder[key] = original; });
}

test("an account event reaches every app that is on, and a failing app stops nobody", async (t) => {
	const { env } = await fixture(t);
	const calls = [];
	swap(t, entry("app-drive", "account.events", "drive-files"), "handler", async ({ userId }) => { calls.push(`drive:${userId}`); });
	swap(t, entry("app-email", "account.events", "mail-data"), "handler", async () => { throw new Error("storage is down"); });
	const failed = await m.emitAccountEvent(env, "user.deleted", { userId: "u1" });
	assert.equal(failed, 1);
	assert.deepEqual(calls, ["drive:u1"], "Drive still cleaned up although Email failed");
	const [failure] = await m.listCleanupFailures(env);
	assert.equal(failure.owner, "app-email");
	assert.equal(failure.entry, "mail-data");
	assert.equal(failure.userId, "u1");
	assert.match(failure.message, /storage is down/);
});

test("an app that is switched off is not told anything", async (t) => {
	const { env } = await fixture(t, ["app-drive"]);
	const calls = [];
	swap(t, entry("app-drive", "account.events", "drive-files"), "handler", async () => { calls.push("drive"); });
	swap(t, entry("app-email", "account.events", "mail-data"), "handler", async () => { calls.push("email"); });
	assert.equal(await m.emitAccountEvent(env, "user.deleted", { userId: "u1" }), 0);
	assert.deepEqual(calls, ["email"]);
	assert.deepEqual(await m.listCleanupFailures(env), []);
});

test("timers run only for apps that are on, by cadence, and one failing job stops no other", async (t) => {
	const { env } = await fixture(t, ["app-contacts"]);
	const ran = [];
	const now = new Date("2026-12-10T10:00:00Z");
	swap(t, entry("app-calendar", "app.jobs", "calendar-reminders"), "run", async () => { ran.push("calendar"); });
	swap(t, entry("app-email", "app.jobs", "trash-retention"), "run", async () => { throw new Error("boom"); });
	swap(t, entry("app-email", "app.jobs", "follow-up-reminders"), "run", async () => { ran.push("follow-up"); });
	swap(t, entry("app-contacts", "app.jobs", "contact-seeding"), "run", async () => { ran.push("contacts"); });
	swap(t, entry("app-email", "app.jobs", "promotions-backfill"), "run", async () => { ran.push("promotions"); });
	await m.runAppJobs(env, now, "frequent");
	assert.deepEqual(ran.sort(), ["calendar", "follow-up"], "frequent jobs of apps that are on");
	ran.length = 0;
	await m.runAppJobs(env, now, "spaced");
	assert.deepEqual(ran, ["promotions"], "the switched-off Contacts seeds nothing");
});

test("a transfer hands Drive files and calendar events to the other account through the apps", async (t) => {
	const { env, database } = await fixture(t);
	database.db.exec("INSERT INTO calendar_events (id, user_id, title, starts_at, ends_at, created_at, updated_at) VALUES ('evt1', 'u1', 'Standup', 1, 2, 1, 1)");
	await m.transferAccountData(env, "u1", "U One", "u2");
	assert.equal(database.db.prepare("SELECT user_id FROM calendar_events WHERE id = 'evt1'").get().user_id, "u2");
});

test("a service is offered only while its app is on", async (t) => {
	const on = await fixture(t);
	const service = await m.getService(on.env, "calendar.v1");
	assert.equal(typeof service.busyChecker, "function");
	assert.equal(await m.getService(on.env, "nothing.v1"), null);
	const off = await fixture(t, ["app-calendar"]);
	assert.equal(await m.getService(off.env, "calendar.v1"), null);
});

const bookable = { id: "b1", userId: "u1", hostIds: ["u1"], name: "Call", slug: "call", description: "", color: "#4285f4", durationMinutes: 30, location: "", weekdays: [0, 1, 2, 3, 4, 5, 6], startTime: "00:00", endTime: "23:00", timeRanges: [{ startTime: "00:00", endTime: "23:00" }], timeZone: "UTC", enabled: true };

test("Booking offers slots with Calendar, and none without it", async (t) => {
	const on = await fixture(t);
	assert.ok((await m.availableBookingSlots(on.env, bookable, 3)).length > 0);
	const off = await fixture(t, ["app-calendar"]);
	assert.deepEqual(await m.availableBookingSlots(off.env, bookable, 3), []);
});

test("each WebDAV area exists only while its app is on", async (t) => {
	const on = await fixture(t);
	assert.equal((await m.loadDavArea(on.env, "calendars")).suffix, ".ics");
	assert.equal((await m.loadDavArea(on.env, "addressbooks")).suffix, ".vcf");
	const off = await fixture(t, ["app-calendar", "app-contacts"]);
	assert.equal(await m.loadDavArea(off.env, "calendars"), null);
	assert.equal(await m.loadDavArea(off.env, "addressbooks"), null);
});

const names = async (env, user) => (await m.activeTools(env, user)).map((tool) => tool.name);

test("tools come from the apps that are on, and from an account only what it may use", async (t) => {
	const user = { id: "u1", calendarEnabled: true };
	const all = await names((await fixture(t)).env, user);
	for (const name of ["list_emails", "get_schedule", "search_contacts", "list_templates"]) assert.ok(all.includes(name), name);
	assert.ok(!(await names((await fixture(t, ["app-calendar"])).env, user)).includes("get_schedule"), "Calendar off");
	assert.ok(!(await names((await fixture(t, ["app-contacts"])).env, user)).includes("search_contacts"), "Contacts off");
	assert.ok(!(await names((await fixture(t)).env, { id: "u1", calendarEnabled: false })).includes("get_schedule"), "account without Calendar");
});

test("over MCP a key sees only tools its scopes allow, and none without an mcp scope", async (t) => {
	const { env } = await fixture(t);
	const registered = [];
	const server = { registerTool: (name) => registered.push(name) };
	const principal = (scopes) => ({ keyId: "k", user: { id: "u1", calendarEnabled: true }, scopes, mailboxIds: [], canApproveOwnSends: false });
	await m.registerPluginMcpTools(server, env, principal(["jmap"]), "http://x", "");
	assert.deepEqual(registered, []);
	await m.registerPluginMcpTools(server, env, principal(["mcp:read"]), "http://x", "");
	assert.ok(registered.includes("list_emails") && registered.includes("list_mailboxes"));
	assert.ok(!registered.includes("search_contacts"), "Assistant-only tools are not offered over MCP");
});
