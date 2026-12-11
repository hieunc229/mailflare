import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const directory = mkdtempSync(join(root, "node_modules", "mailflare-calls-"));
after(() => rmSync(directory, { recursive: true, force: true }));
await build({
	stdin: {
		contents: `
			export { SqliteDatabase } from "./server/runtime/sqlite-database.ts";
			export { applyMigrations } from "./server/runtime/migrate.ts";
			export { createSession } from "./src/lib/auth/session.ts";
			export * as eventsRoute from "./packages/plugin-app-calendar/src/routes/calendar/events/route.ts";
			export * as eventRoute from "./packages/plugin-app-calendar/src/routes/calendar/events/[eventId]/route.ts";
			export * as retryRoute from "./packages/plugin-app-calendar/src/routes/calendar/events/[eventId]/video/route.ts";
			export * as statusRoute from "./src/app/api/calls/status/route.ts";
			export * as settingsRoute from "./src/app/api/calls/settings/route.ts";
			export { ensureMeetingLink } from "./src/lib/meetings/service.ts";
			export { setChosenVideoProvider } from "./src/lib/meetings/settings.ts";
		`,
		resolveDir: root,
		sourcefile: "calls-entry.ts",
	},
	outfile: join(directory, "entry.mjs"),
	bundle: true, platform: "node", format: "esm", target: "node24",
	tsconfig: join(root, "tsconfig.json"), packages: "external",
	alias: { "next/headers": "next/headers.js", "next/server": "next/server.js", "cloudflare:workers": "./server/runtime/cloudflare-workers.ts" },
	plugins: [{ name: "video-stub", setup: (b) => b.onResolve({ filter: /generated-video$/ }, () => ({ path: join(root, "tests/fixtures/call-providers.ts") })) }],
	logLevel: "silent",
});
const m = await import(pathToFileURL(join(directory, "entry.mjs")).href);
const control = globalThis.__videoControl;

async function fixture(t, { appOn = true, provider = "jitsi", admin = true } = {}) {
	const database = new m.SqliteDatabase(":memory:");
	t.after(() => database.db.close());
	await m.applyMigrations(database, join(root, "drizzle/migrations"));
	database.db.prepare("INSERT INTO users (id, email, password_hash, name, role, is_primary_admin, created_at) VALUES ('u1', 'u1@one.test', 'hash', 'U One', ?, ?, 1)").run(admin ? "admin" : "user", admin ? 1 : 0);
	database.db.exec("INSERT INTO license_settings (id, instance_id, plan, state, features, updated_at) VALUES ('default', 'video-test', 'team', 'active', '[]', 1)");
	if (appOn) database.db.exec("INSERT INTO plugin_states (plugin_id, enabled, updated_at) VALUES ('app-calls', 1, 1)");
	const env = { DB: database, MAILFLARE_RUNTIME: "node", CF_TOKEN: "test-only" };
	globalThis.__mailflareNodeEnv = env;
	t.after(() => { delete globalThis.__mailflareNodeEnv; });
	if (provider) await m.setChosenVideoProvider(env, provider);
	control.fail = false;
	control.created = 0;
	control.cancelled.length = 0;
	const token = await m.createSession(env, "u1");
	const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
	const post = (body) => m.eventsRoute.POST(new Request("https://mail.test/api/calendar/events", { method: "POST", headers, body: JSON.stringify(body) }));
	const base = { title: "Planning", startsAt: "2026-12-20T10:00:00Z", endsAt: "2026-12-20T11:00:00Z" };
	return { env, database, headers, post, base };
}

test("a new app arrives off: no status and no room, but the provider can be chosen", async (t) => {
	const { env, headers } = await fixture(t, { appOn: false });
	assert.equal((await m.statusRoute.GET(new Request("https://mail.test/api/calls/status", { headers }))).status, 404);
	assert.equal((await m.settingsRoute.GET(new Request("https://mail.test/api/calls/settings", { headers }))).status, 200, "settings answer while the app is off");
	await assert.rejects(m.ensureMeetingLink(env, { userId: "u1", eventRef: "evt1", requestId: "request-0001", title: "x", startsAt: new Date(), endsAt: new Date() }), { code: "unavailable" });
});

test("turned on without a chosen provider there is no room, and the editor is not offered it", async (t) => {
	const { env, headers, post, base } = await fixture(t, { provider: null });
	assert.deepEqual(await (await m.statusRoute.GET(new Request("https://mail.test/api/calls/status", { headers }))).json(), { ready: false });
	await assert.rejects(m.ensureMeetingLink(env, { userId: "u1", eventRef: "evt1", requestId: "request-0001", title: "x", startsAt: new Date(), endsAt: new Date() }), { code: "no_provider" });
	const response = await post({ ...base, videoCall: true, requestId: "request-0001" });
	assert.equal(response.status, 409, "nothing is stored when the app cannot make the room");
	assert.equal(env.DB.db.prepare("SELECT COUNT(*) AS n FROM calendar_events").get().n, 0);
});

test("a room is the same room when asked again, and a different request gets a different one", async (t) => {
	const { env } = await fixture(t);
	const ask = (requestId, eventRef = "evt-a") => m.ensureMeetingLink(env, { userId: "u1", eventRef, requestId, title: "Standup", startsAt: new Date("2026-12-20T10:00:00Z"), endsAt: new Date("2026-12-20T10:30:00Z") });
	const first = await ask("request-0001");
	const again = await ask("request-0001", "evt-other");
	assert.equal(again.meetingId, first.meetingId);
	assert.equal(again.joinUrl, first.joinUrl);
	assert.equal(again.eventId, "evt-a", "a retry cannot move the room to another event");
	assert.match(first.joinUrl, /^https:\/\/meet\.jit\.si\/mailflare-[a-z0-9]{20}$/);
	assert.notEqual((await ask("request-0002", "evt-b")).joinUrl, first.joinUrl);
	assert.equal(env.DB.db.prepare("SELECT COUNT(*) AS n FROM meeting_links").get().n, 2);
	await assert.rejects(ask("short"), { code: "bad_request" });
});

test("an event with a video call gets the link in its description and keeps its place", async (t) => {
	const { env, post, base } = await fixture(t);
	const response = await post({ ...base, description: "Agenda", location: "Room 4", videoCall: true, requestId: "request-0001" });
	assert.equal(response.status, 200);
	const body = await response.json();
	assert.equal(body.meeting.status, "ready");
	assert.equal(body.event.location, "Room 4", "a physical location stays");
	assert.equal(body.event.description, `Agenda\n\nVideo call: ${body.meeting.joinUrl}`);
	const row = env.DB.db.prepare("SELECT event_id, status, join_url FROM meeting_links").get();
	assert.deepEqual({ ...row }, { event_id: body.event.id, status: "ready", join_url: body.meeting.joinUrl });
});

test("saving the same event twice gives one event and one room", async (t) => {
	const { env, post, base } = await fixture(t);
	const first = await (await post({ ...base, videoCall: true, requestId: "request-0001" })).json();
	const second = await (await post({ ...base, videoCall: true, requestId: "request-0001" })).json();
	assert.equal(second.event.id, first.event.id);
	assert.equal(second.meeting.joinUrl, first.meeting.joinUrl);
	assert.equal(env.DB.db.prepare("SELECT COUNT(*) AS n FROM calendar_events").get().n, 1);
	assert.equal(env.DB.db.prepare("SELECT COUNT(*) AS n FROM meeting_links").get().n, 1);
	assert.equal((await post({ ...base, videoCall: true })).status, 400, "a request id is required");
});

test("an event without a video call is unchanged", async (t) => {
	const { env, post, base } = await fixture(t);
	const body = await (await post({ ...base, description: "Plain" })).json();
	assert.equal(body.event.description, "Plain");
	assert.equal("meeting" in body, false);
	assert.equal(env.DB.db.prepare("SELECT COUNT(*) AS n FROM meeting_links").get().n, 0);
});

test("a failing provider saves the event and holds invitations, and a retry makes one room", async (t) => {
	const { env, database, headers, post, base } = await fixture(t, { provider: "flaky" });
	control.fail = true;
	const failed = await (await post({ ...base, videoCall: true, requestId: "request-0001", attendees: ["guest@x.test"], mailboxId: null })).json();
	assert.equal(failed.meeting.status, "failed");
	assert.equal(failed.event.description, "", "no link yet");
	assert.equal(database.db.prepare("SELECT status FROM meeting_links").get().status, "failed");
	// The same save again must not make a second event: the failed room is retried through the same request.
	control.fail = false;
	const retry = await m.retryRoute.POST(new Request(`https://mail.test/api/calendar/events/${failed.event.id}/video`, { method: "POST", headers, body: "{}" }), { params: Promise.resolve({ eventId: failed.event.id }) });
	assert.equal(retry.status, 200);
	const body = await retry.json();
	assert.equal(body.meeting.joinUrl, "https://video.test/request-0001");
	assert.equal(control.created, 1);
	assert.match(database.db.prepare("SELECT description FROM calendar_events").get().description, /Video call: https:\/\/video\.test\/request-0001/);
	assert.equal((await m.retryRoute.POST(new Request("https://x.test", { method: "POST", headers, body: "{}" }), { params: Promise.resolve({ eventId: failed.event.id }) })).status, 409, "a ready room is not made again");
	assert.equal(database.db.prepare("SELECT COUNT(*) AS n FROM calendar_events").get().n, 1);
});

test("deleting the event closes its room, and repeating it is harmless", async (t) => {
	const { env, database, headers, post, base } = await fixture(t, { provider: "flaky" });
	const created = await (await post({ ...base, videoCall: true, requestId: "request-0001" })).json();
	const remove = () => m.eventRoute.DELETE(new Request(`https://mail.test/api/calendar/events/${created.event.id}`, { method: "DELETE", headers, body: "{}" }), { params: Promise.resolve({ eventId: created.event.id }) });
	assert.equal((await remove()).status, 200);
	assert.deepEqual(control.cancelled, ["room-request-0001"]);
	assert.equal(database.db.prepare("SELECT status FROM meeting_links").get().status, "cancelled");
	await m.eventRoute.DELETE(new Request("https://x.test", { method: "DELETE", headers, body: "{}" }), { params: Promise.resolve({ eventId: created.event.id }) });
	assert.deepEqual(control.cancelled, ["room-request-0001"], "closed once");
});

test("only the primary administrator chooses the provider, and only one in the build", async (t) => {
	const { headers } = await fixture(t);
	const put = (provider, h = headers) => m.settingsRoute.PUT(new Request("https://mail.test/api/calls/settings", { method: "PUT", headers: { ...h, Origin: "https://mail.test" }, body: JSON.stringify({ provider }) }));
	assert.equal((await put("nope")).status, 400);
	const saved = await (await put("flaky")).json();
	assert.equal(saved.chosen, "flaky");
	assert.deepEqual(saved.providers.map((p) => p.provider), ["jitsi", "flaky"]);
	assert.equal((await put(null)).status, 200);
});

test("a member who is not an administrator cannot change the provider", async (t) => {
	const { headers } = await fixture(t, { admin: false });
	const response = await m.settingsRoute.PUT(new Request("https://mail.test/api/calls/settings", { method: "PUT", headers: { ...headers, Origin: "https://mail.test" }, body: JSON.stringify({ provider: "jitsi" }) }));
	assert.equal(response.status, 403);
});
