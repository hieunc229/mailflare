import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const directory = mkdtempSync(join(root, "node_modules", "mailflare-calls-cloudflare-"));
after(() => rmSync(directory, { recursive: true, force: true }));
await build({
	stdin: {
		contents: `
			export * as config from "./packages/plugin-calls-cloudflare/src/config.ts";
			export { default as provider } from "./packages/plugin-calls-cloudflare/src/video.ts";
			export { default as plugin } from "./packages/plugin-calls-cloudflare/src/index.ts";
			export * as link from "./packages/plugin-calls-cloudflare/src/link.ts";
			export * as grid from "./packages/plugin-calls-cloudflare/src/grid.ts";
			export { getGuestCallHeaders, getSecurityHeaders } from "./src/lib/security/headers.ts";
		`,
		resolveDir: root,
		sourcefile: "calls-cloudflare-entry.ts",
	},
	outfile: join(directory, "entry.mjs"),
	bundle: true, platform: "node", format: "esm", target: "node24",
	tsconfig: join(root, "tsconfig.json"), packages: "external",
});
const { config, provider, plugin, link, grid, getGuestCallHeaders, getSecurityHeaders } = await import(pathToFileURL(join(directory, "entry.mjs")).href);

const MEETING = "3f2b8c1e-9a4d-4e7b-8c55-0a1b2c3d4e5f";
const env = { CF_ACCOUNT_ID: "acct1", CF_VIDEO_TOKEN: "video-token", CF_TOKEN: "general-token", CF_VIDEO_APP_ID: "app1", APP_URL: "https://mail.example.com" };

/** A fake Cloudflare: records every call and answers from `answers`, keyed by "METHOD /path-after-the-app". */
function fakeCloudflare(answers) {
	const calls = [];
	const fetcher = async (url, init) => {
		const parsed = new URL(url);
		const path = parsed.pathname.replace("/client/v4/accounts/acct1/realtime/kit/app1", "");
		calls.push({ host: parsed.hostname, method: init.method, path, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
		const answer = answers[`${init.method} ${path}`] ?? { status: 404, body: { success: false, error: { message: "not found" } } };
		return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
	};
	return { calls, fetcher };
}

const presets = { "GET /presets": { body: { success: true, data: [{ name: "group_call_host", config: { view_type: "GROUP_CALL" } }, { name: "group_call_participant", config: { view_type: "GROUP_CALL" } }] } } };

test("settings: names what is missing and prefers the video token", () => {
	assert.deepEqual(config.missingSettings({}), ["CF_ACCOUNT_ID", "CF_VIDEO_TOKEN (or CF_TOKEN)", "CF_VIDEO_APP_ID (or choose an app in Admin → System → Calls)", "APP_URL"]);
	assert.deepEqual(config.missingSettings(env), []);
	assert.equal(config.readConfig(env).token, "video-token");
	assert.equal(config.readConfig({ ...env, CF_VIDEO_TOKEN: undefined }).token, "general-token");
	assert.throws(() => config.readConfig({ ...env, CF_VIDEO_APP_ID: "" }), /CF_VIDEO_APP_ID/);
	assert.equal(config.isUnconfigured({ CF_TOKEN: "x", CF_ACCOUNT_ID: "y", APP_URL: "https://a.example" }), true, "mail's own variables do not count as video being set up");
	assert.equal(config.isUnconfigured({ CF_VIDEO_APP_ID: "app1" }), false);
});

test("settings: guests need a secure address", () => {
	assert.equal(config.originOf("https://mail.example.com/some/path"), "https://mail.example.com");
	assert.equal(config.originOf("http://localhost:3000"), "http://localhost:3000");
	assert.equal(config.originOf("http://mail.example.com"), null);
	assert.equal(config.originOf("not a url"), null);
	assert.equal(config.originOf(undefined), null);
});

test("meeting ids, join addresses and guest names", () => {
	assert.equal(config.isMeetingId(MEETING), true);
	for (const bad of ["", "abc", `${MEETING}/../x`, `${MEETING}x`, 5, null, "../../etc"]) assert.equal(config.isMeetingId(bad), false);
	assert.equal(config.joinUrlFor("https://mail.example.com", MEETING.toUpperCase(), "video", "SIG"), `https://mail.example.com/calls/${MEETING}?m=v&s=SIG`);
	assert.equal(config.joinUrlFor("https://mail.example.com", MEETING, "audio", "SIG"), `https://mail.example.com/calls/${MEETING}?m=a&s=SIG`);
	assert.equal(config.modeFromParam("v"), "video");
	for (const other of ["a", "", null, undefined, "video", "V"]) assert.equal(config.modeFromParam(other), "audio", "anything unclear is a call without video");
	assert.equal(config.cleanGuestName("  Ada\u0000  Lovelace \n"), "Ada Lovelace");
	assert.equal(config.cleanGuestName(""), "Guest");
	assert.equal(config.cleanGuestName(42), "Guest");
	assert.equal(config.cleanGuestName("x".repeat(200)).length, 60);
});

test("preset: a named one must exist, otherwise a participant preset is found", () => {
	const list = [{ name: "group_call_host", viewType: "GROUP_CALL" }, { name: "webinar_participant", viewType: "WEBINAR" }, { name: "group_call_participant", viewType: "GROUP_CALL" }];
	assert.equal(config.pickPreset("group_call_host", list), "group_call_host");
	assert.throws(() => config.pickPreset("missing", list), /does not exist.*group_call_host/);
	assert.equal(config.pickPreset(null, list), "group_call_participant");
	assert.equal(config.pickPreset(null, [{ name: "Guests", viewType: null }]), "Guests");
	assert.throws(() => config.pickPreset(null, [{ name: "group_call_host", viewType: "GROUP_CALL" }]), /CF_VIDEO_PRESET/);
});

test("provider: makes one meeting and returns a signed address on this installation", async () => {
	const cloud = fakeCloudflare({ "POST /meetings": { status: 201, body: { success: true, data: { id: MEETING } } } });
	const room = await provider.ensureRoom({ env, settings: async () => ({}), fetch: cloud.fetcher }, { requestId: "req-12345678", title: "Planning", startsAt: new Date(), endsAt: new Date(), video: true });
	const signature = await link.signJoin("video-token", MEETING, "video");
	assert.deepEqual(room, { providerRoomId: MEETING, joinUrl: `https://mail.example.com/calls/${MEETING}?m=v&s=${signature}` });
	const voice = await provider.ensureRoom({ env, settings: async () => ({}), fetch: cloud.fetcher }, { requestId: "req-12345679", title: "Chat", startsAt: new Date(), endsAt: new Date(), video: false });
	assert.match(voice.joinUrl, /\?m=a&s=/);
	assert.notEqual(new URL(voice.joinUrl).searchParams.get("s"), signature, "the two modes are signed differently");
	assert.equal(cloud.calls.length, 1);
	assert.equal(cloud.calls[0].host, "api.cloudflare.com");
	assert.equal(cloud.calls[0].headers.Authorization, "Bearer video-token");
	assert.deepEqual(cloud.calls[0].body, { title: "Planning" });
	assert.equal(JSON.stringify(room).includes("video-token"), false, "the join address never carries the token");
});

test("provider: only api.cloudflare.com is allowed and the declared variables cover what is read", () => {
	assert.deepEqual(provider.allowedHosts, ["api.cloudflare.com"]);
	for (const name of ["CF_ACCOUNT_ID", "CF_VIDEO_TOKEN", "CF_TOKEN", "CF_VIDEO_APP_ID", "CF_VIDEO_PRESET", "CF_CALL_PRESET", "CF_VIDEO_SECRET", "APP_URL"]) assert.ok(provider.env.includes(name), name);
});

test("provider: a refused token or missing preset gives an admin a clear message", async () => {
	const refused = fakeCloudflare({ "GET /presets": { status: 403, body: { success: false, error: { message: "forbidden" } } } });
	await assert.rejects(provider.validate({ env, settings: async () => ({}), fetch: refused.fetcher }), /Realtime/);
	const ok = fakeCloudflare(presets);
	await provider.validate({ env, settings: async () => ({}), fetch: ok.fetcher });
	await assert.rejects(provider.validate({ env: { ...env, CF_VIDEO_PRESET: "nope" }, settings: async () => ({}), fetch: ok.fetcher }), /"nope".*group_call_participant/);
	await assert.rejects(provider.validate({ env: { ...env, CF_VIDEO_APP_ID: "" }, settings: async () => ({}), fetch: ok.fetcher }), /CF_VIDEO_APP_ID/);
});

test("provider: closing a room sends people out, turns the meeting off and tolerates an empty or missing one", async () => {
	const live = fakeCloudflare({ [`POST /meetings/${MEETING}/active-session/kick-all`]: { body: { success: true } }, [`PATCH /meetings/${MEETING}`]: { body: { success: true, data: {} } } });
	await provider.cancelRoom({ env, settings: async () => ({}), fetch: live.fetcher }, { providerRoomId: MEETING });
	assert.deepEqual(live.calls.map((call) => `${call.method} ${call.path}`), [`POST /meetings/${MEETING}/active-session/kick-all`, `PATCH /meetings/${MEETING}`]);
	assert.deepEqual(live.calls[1].body, { status: "INACTIVE" }, "a deleted room no longer lets anyone in");
	const empty = fakeCloudflare({});
	await provider.cancelRoom({ env, settings: async () => ({}), fetch: empty.fetcher }, { providerRoomId: MEETING });
	const broken = fakeCloudflare({ [`POST /meetings/${MEETING}/active-session/kick-all`]: { status: 500, body: { success: false } } });
	await assert.rejects(provider.cancelRoom({ env, settings: async () => ({}), fetch: broken.fetcher }, { providerRoomId: MEETING }));
});
	await provider.cancelRoom({ env, settings: async () => ({}), fetch: live.fetcher }, { providerRoomId: MEETING });
	assert.equal(live.calls.length, 1);
	const empty = fakeCloudflare({});
	await provider.cancelRoom({ env, settings: async () => ({}), fetch: empty.fetcher }, { providerRoomId: MEETING });
	const broken = fakeCloudflare({ [`POST /meetings/${MEETING}/active-session/kick-all`]: { status: 500, body: { success: false } } });
	await assert.rejects(provider.cancelRoom({ env, settings: async () => ({}), fetch: broken.fetcher }, { providerRoomId: MEETING }));
});

const joinRoute = plugin.routes.find((route) => route.path === "join");
const joinRequest = (body) => ({ request: new Request("https://mail.example.com/api/plugins/calls-cloudflare/join", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }), params: {}, user: null });
const participant = { [`POST /meetings/${MEETING}/participants`]: { status: 201, body: { success: true, data: { id: "p1", token: "guest-token" } } } };

test("join route: public, limited, and POST only", () => {
	assert.equal(joinRoute.public, true);
	assert.equal(joinRoute.method, "POST");
	assert.ok(joinRoute.rateLimit <= 30);
});

test("join route: a guest gets a pass that is theirs alone", async () => {
	const cloud = fakeCloudflare({ ...presets, ...participant });
	const ctx = { env, http: { fetch: cloud.fetcher } };
	const first = await joinRoute.handler(joinRequest({ meetingId: MEETING, name: "  Ada  " }), ctx);
	assert.equal(first.status, 200);
	assert.equal(first.headers.get("Cache-Control"), "no-store");
	assert.deepEqual(await first.json(), { authToken: "guest-token", video: false }, "an address without a signature is a call without video");
	const added = cloud.calls.find((call) => call.method === "POST" && call.path.endsWith("/participants"));
	assert.equal(added.body.name, "Ada");
	assert.equal(added.body.preset_name, "group_call_participant");
	await joinRoute.handler(joinRequest({ meetingId: MEETING }), ctx);
	const ids = cloud.calls.filter((call) => call.path.endsWith("/participants")).map((call) => call.body.custom_participant_id);
	assert.equal(new Set(ids).size, 2, "each join is a new participant, so a token is never shared");
});

test("join route: a named preset skips the lookup", async () => {
	const cloud = fakeCloudflare(participant);
	const response = await joinRoute.handler(joinRequest({ meetingId: MEETING, name: "Ada" }), { env: { ...env, CF_VIDEO_PRESET: "guests" }, http: { fetch: cloud.fetcher } });
	assert.equal(response.status, 200);
	assert.equal(cloud.calls.some((call) => call.path === "/presets"), false);
	assert.equal(cloud.calls[0].body.preset_name, "guests");
});

test("join route: bad input never reaches Cloudflare, and failures do not leak settings", async () => {
	const cloud = fakeCloudflare({ ...presets, ...participant });
	const ctx = { env, http: { fetch: cloud.fetcher } };
	for (const body of [{ meetingId: "../../apps" }, { name: "Ada" }, {}, "not json"]) {
		const response = await joinRoute.handler(joinRequest(body), ctx);
		assert.equal(response.status, 400);
	}
	assert.equal(cloud.calls.length, 0);
	const gone = await joinRoute.handler(joinRequest({ meetingId: "11111111-1111-4111-8111-111111111111" }), ctx);
	assert.equal(gone.status, 404);
	const down = await joinRoute.handler(joinRequest({ meetingId: MEETING }), { env, http: { fetch: fakeCloudflare({ ...presets, [`POST /meetings/${MEETING}/participants`]: { status: 403, body: { success: false, error: { message: "bad token video-token" } } } }).fetcher } });
	assert.equal(down.status, 502);
	const text = await down.text();
	assert.equal(text.includes("video-token") || text.includes("Realtime"), false);
	const unset = await joinRoute.handler(joinRequest({ meetingId: MEETING }), { env: {}, http: { fetch: cloud.fetcher } });
	assert.equal(unset.status, 502);
});

const check = plugin.registers["setup.checks"][0];

test("Admin -> System check: not in use, half set up, and working", async () => {
	assert.equal((await check.run({ env: { CF_TOKEN: "x", CF_ACCOUNT_ID: "a" } })).status, "ok");
	const half = await check.run({ env: { CF_VIDEO_APP_ID: "app1" } });
	assert.equal(half.status, "missing");
	assert.match(half.message, /CF_ACCOUNT_ID/);
	const working = await check.run({ env, http: { fetch: fakeCloudflare(presets).fetcher } });
	assert.equal(working.status, "ok");
	assert.match(working.message, /group_call_participant/);
	const refused = await check.run({ env, http: { fetch: fakeCloudflare({ "GET /presets": { status: 403, body: { success: false } } }).fetcher } });
	assert.equal(refused.status, "warning");
});

test("security headers: only the guest page may use the camera and microphone", () => {
	const header = (list, key) => list.find((entry) => entry.key === key).value;
	assert.match(header(getSecurityHeaders(), "Permissions-Policy"), /camera=\(\)/);
	assert.match(header(getSecurityHeaders(), "Content-Security-Policy"), /connect-src 'self' ws: wss: https:\/\/challenges\.cloudflare\.com/);
	const meeting = getGuestCallHeaders();
	assert.match(header(meeting, "Permissions-Policy"), /camera=\(self\).*microphone=\(self\)/);
	assert.match(header(meeting, "Content-Security-Policy"), /connect-src 'self' https: wss: ws:/);
	assert.match(header(meeting, "Content-Security-Policy"), /frame-ancestors 'self'/);
	assert.equal(header(meeting, "X-Frame-Options"), "SAMEORIGIN");
	assert.equal(meeting.length, getSecurityHeaders().length);
});

test("join route: video only when the address was signed for it", async () => {
	const cloud = fakeCloudflare({ ...presets, ...participant });
	const ctx = { env: { ...env, CF_CALL_PRESET: "group_call_participant_audio" }, http: { fetch: cloud.fetcher } };
	const signed = await link.signJoin("video-token", MEETING, "video");
	const good = await (await joinRoute.handler(joinRequest({ meetingId: MEETING, mode: "v", signature: signed }), ctx)).json();
	assert.equal(good.video, true);
	assert.equal(cloud.calls.at(-1).body.preset_name, "group_call_participant", "a video call uses the video preset");
	for (const forged of [{ mode: "v", signature: "x".repeat(22) }, { mode: "v" }, { mode: "v", signature: await link.signJoin("video-token", "11111111-1111-4111-8111-111111111111", "video") }, { mode: "v", signature: await link.signJoin("video-token", MEETING, "audio") }]) {
		const answer = await (await joinRoute.handler(joinRequest({ meetingId: MEETING, ...forged }), ctx)).json();
		assert.equal(answer.video, false, "a signature for something else does not turn video on");
		assert.equal(cloud.calls.at(-1).body.preset_name, "group_call_participant_audio", "a call without video uses the audio-only preset when there is one");
	}
	const audio = await joinRoute.handler(joinRequest({ meetingId: MEETING, mode: "a", signature: await link.signJoin("video-token", MEETING, "audio") }), { env, http: { fetch: cloud.fetcher } });
	assert.equal((await audio.json()).video, false);
	assert.equal(cloud.calls.at(-1).body.preset_name, "group_call_participant", "without an audio-only preset the video preset is used and the page limits video");
});

test("join links: signed per meeting and mode, and only the right signature passes", async () => {
	const signature = await link.signJoin("secret", MEETING, "video");
	assert.equal(signature.length, 22);
	assert.match(signature, /^[A-Za-z0-9_-]+$/);
	assert.equal(await link.verifyJoin("secret", MEETING, "video", signature), true);
	assert.equal(await link.verifyJoin("secret", MEETING.toUpperCase(), "video", signature), true, "the id's letter case does not matter");
	assert.equal(await link.verifyJoin("other", MEETING, "video", signature), false);
	assert.equal(await link.verifyJoin("secret", MEETING, "audio", signature), false);
	assert.equal(await link.verifyJoin("secret", "11111111-1111-4111-8111-111111111111", "video", signature), false);
	for (const bad of [undefined, null, 5, "", "short", `${signature}x`]) assert.equal(await link.verifyJoin("secret", MEETING, "video", bad), false);
});

test("the video secret keeps old links working when the token changes", () => {
	assert.equal(config.readConfig({ ...env, CF_VIDEO_SECRET: "s3" }).secret, "s3");
	assert.equal(config.readConfig(env).secret, "video-token");
	assert.equal(config.readConfig({ ...env, CF_CALL_PRESET: "audio_only" }).callPreset, "audio_only");
	assert.equal(config.readConfig(env).callPreset, null);
});

test("grid: at most four in a row, the biggest tiles that fit, and it follows the size of the box", () => {
	assert.deepEqual(grid.bestGrid(1200, 700, 1).columns, 1);
	for (let count = 1; count <= 16; count++) {
		const result = grid.bestGrid(1600, 800, count);
		assert.ok(result.columns <= 4, `${count} people use at most four columns`);
		assert.ok(result.columns * result.rows >= count);
		assert.ok(result.tileWidth * result.columns + 8 * (result.columns - 1) <= 1600, "tiles fit the width");
		assert.ok(result.tileHeight * result.rows + 8 * (result.rows - 1) <= 800, "tiles fit the height");
		assert.ok(Math.abs(result.tileWidth / result.tileHeight - 16 / 9) < 0.1, "tiles keep a 16:9 shape");
	}
	assert.equal(grid.bestGrid(1600, 800, 9).rows, 3, "nine people go to a third row");
	assert.equal(grid.bestGrid(1600, 800, 5).columns <= 4, true);
	const wide = grid.bestGrid(1600, 400, 4);
	const narrow = grid.bestGrid(400, 900, 4);
	assert.ok(wide.columns > narrow.columns, "a narrow box stacks people into rows");
	assert.equal(narrow.columns, 1);
	assert.deepEqual(grid.bestGrid(0, 500, 3), { columns: 1, rows: 1, tileWidth: 0, tileHeight: 0 });
	assert.deepEqual(grid.bestGrid(500, 500, 0), { columns: 1, rows: 1, tileWidth: 0, tileHeight: 0 });
});

const APP = "7c1d2e3f-4a5b-4c6d-8e7f-90a1b2c3d4e5";
const { CF_VIDEO_APP_ID: _unused, ...noApp } = env;

test("app: the variable wins, else the one an admin saved, and a bad saved value is ignored", () => {
	assert.equal(config.appIdFrom(env, { appId: APP }), "app1");
	assert.equal(config.appIdFrom(noApp, { appId: APP }), APP);
	for (const bad of [undefined, null, "", "not-a-uuid", 7]) assert.equal(config.appIdFrom(noApp, { appId: bad }), "");
	assert.deepEqual(config.missingSettings(noApp, { appId: APP }), []);
	assert.equal(config.missingSettings(noApp).length, 1);
	assert.equal(config.readConfig(noApp, { appId: APP }).appId, APP);
	assert.equal(config.isUnconfigured({}, { appId: APP }), false);
	assert.throws(() => config.readAccount({ CF_ACCOUNT_ID: "a" }), /CF_VIDEO_TOKEN/);
});

test("app: rooms are made in the saved app when no variable names one", async () => {
	const calls = [];
	const fetcher = async (url, init) => {
		calls.push({ url, method: init.method });
		return new Response(JSON.stringify({ success: true, data: { id: MEETING } }), { status: 201 });
	};
	await provider.ensureRoom({ env: noApp, settings: async () => ({ appId: APP }), fetch: fetcher }, { requestId: "req-12345678", title: "Planning", startsAt: new Date(), endsAt: new Date(), video: true });
	assert.ok(calls[0].url.includes(`/realtime/kit/${APP}/meetings`), calls[0].url);
	assert.equal(provider.pluginId, "calls-cloudflare");
});

/** A fake account level of Cloudflare: lists and creates apps. */
function fakeApps({ apps = [], failWith } = {}) {
	const calls = [];
	const fetcher = async (url, init) => {
		const parsed = new URL(url);
		calls.push({ method: init.method, path: parsed.pathname + parsed.search, body: init.body ? JSON.parse(init.body) : undefined, auth: init.headers.Authorization });
		if (failWith) return new Response(JSON.stringify({ success: false, errors: [{ message: "nope" }] }), { status: failWith });
		if (init.method === "POST") {
			const made = { id: APP, name: JSON.parse(init.body).name };
			apps.push(made);
			return new Response(JSON.stringify({ success: true, data: { app: made } }), { status: 200 });
		}
		return new Response(JSON.stringify({ success: true, data: apps }), { status: 200 });
	};
	return { calls, fetcher };
}

function settingsStore(initial = {}) {
	const values = { ...initial };
	return { values, get: async () => ({ ...values }), set: async (patch) => { for (const [key, value] of Object.entries(patch)) { if (value === null) delete values[key]; else values[key] = value; } } };
}

const adminRoute = (method, path) => plugin.routes.find((route) => route.method === method && route.path === path);
const adminRequest = (method, body) => ({ request: new Request("https://mail.example.com/api/plugins/calls-cloudflare/x", { method, body: body === undefined ? undefined : JSON.stringify(body) }), params: {}, user: { id: "u", email: "a@example.com", role: "admin" } });

test("app routes: only the primary administrator, and never public", () => {
	for (const [method, path] of [["GET", "apps"], ["POST", "apps"], ["PUT", "app"]]) {
		const route = adminRoute(method, path);
		assert.ok(route, `${method} ${path} exists`);
		assert.equal(route.permission, "primary");
		assert.ok(!route.public);
	}
	assert.ok(plugin.settingsSchema.appId);
	assert.ok(plugin.capabilities.includes("settings"));
});

test("app routes: list, create and choose", async () => {
	const cloud = fakeApps({ apps: [{ id: "11111111-1111-4111-8111-111111111111", name: "Old" }] });
	const store = settingsStore();
	const ctx = { env: noApp, http: { fetch: cloud.fetcher }, settings: store };

	const listed = await (await adminRoute("GET", "apps").handler(adminRequest("GET"), ctx)).json();
	assert.deepEqual(listed, { apps: [{ id: "11111111-1111-4111-8111-111111111111", name: "Old" }], selected: null, fromEnv: false });
	assert.equal(cloud.calls[0].auth, "Bearer video-token");
	assert.match(cloud.calls[0].path, /\/accounts\/acct1\/realtime\/kit\/apps\?per_page=100$/);

	const created = await adminRoute("POST", "apps").handler(adminRequest("POST", { name: "  Mailflare  " }), ctx);
	assert.equal(created.status, 201);
	assert.equal(cloud.calls.find((call) => call.method === "POST").body.name, "Mailflare");
	assert.equal(store.values.appId, APP, "a new app is used straight away");
	assert.equal((await created.json()).selected, APP);

	const other = "11111111-1111-4111-8111-111111111111";
	const chosen = await adminRoute("PUT", "app").handler(adminRequest("PUT", { appId: other }), ctx);
	assert.equal(chosen.status, 200);
	assert.equal(store.values.appId, other);
	assert.equal((await adminRoute("PUT", "app").handler(adminRequest("PUT", { appId: null }), ctx)).status, 200);
	assert.equal(store.values.appId, undefined, "null stops using an app");
});

test("app routes: refuse bad input, strangers' apps and a variable that already decides", async () => {
	const cloud = fakeApps({ apps: [{ id: APP, name: "Mine" }] });
	const store = settingsStore();
	const ctx = { env: noApp, http: { fetch: cloud.fetcher }, settings: store };
	for (const body of [{}, { name: "" }, { name: "x".repeat(61) }, { name: 5 }]) assert.equal((await adminRoute("POST", "apps").handler(adminRequest("POST", body), ctx)).status, 400);
	for (const body of [{}, { appId: "nope" }, { appId: 5 }]) assert.equal((await adminRoute("PUT", "app").handler(adminRequest("PUT", body), ctx)).status, 400);
	const stranger = await adminRoute("PUT", "app").handler(adminRequest("PUT", { appId: "22222222-2222-4222-8222-222222222222" }), ctx);
	assert.equal(stranger.status, 400, "only an app Cloudflare lists can be chosen");
	assert.equal(store.values.appId, undefined);

	const fixed = { env, http: { fetch: cloud.fetcher }, settings: store };
	assert.equal((await adminRoute("POST", "apps").handler(adminRequest("POST", { name: "x" }), fixed)).status, 409);
	assert.equal((await adminRoute("PUT", "app").handler(adminRequest("PUT", { appId: APP }), fixed)).status, 409);
	assert.equal((await (await adminRoute("GET", "apps").handler(adminRequest("GET"), fixed)).json()).fromEnv, true);
});

test("app routes: Cloudflare and setup problems reach the admin as plain messages", async () => {
	const refused = await adminRoute("GET", "apps").handler(adminRequest("GET"), { env: noApp, http: { fetch: fakeApps({ failWith: 403 }).fetcher }, settings: settingsStore() });
	assert.equal(refused.status, 403);
	assert.match((await refused.json()).error, /Realtime/);
	const unset = await adminRoute("GET", "apps").handler(adminRequest("GET"), { env: {}, http: { fetch: fakeApps().fetcher }, settings: settingsStore() });
	assert.equal(unset.status, 409);
	assert.match((await unset.json()).error, /CF_ACCOUNT_ID/);
});

test("join route: uses the saved app when no variable names one", async () => {
	const cloud = fakeCloudflare({ ...presets, ...participant });
	const urls = [];
	const fetcher = async (url, init) => { urls.push(url); return cloud.fetcher(url.replace(`/kit/${APP}`, "/kit/app1"), init); };
	const response = await joinRoute.handler(joinRequest({ meetingId: MEETING, name: "Ada" }), { env: noApp, http: { fetch: fetcher }, settings: settingsStore({ appId: APP }) });
	assert.equal(response.status, 200);
	assert.ok(urls.every((url) => url.includes(`/kit/${APP}/`)));
});
