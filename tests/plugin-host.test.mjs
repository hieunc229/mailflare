import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = mkdtempSync(join(root, "tests", ".tmp-plugin-host-"));
after(() => rmSync(outDir, { recursive: true, force: true }));

await build({
	entryPoints: {
		bus: join(root, "src/lib/plugins/bus-utils.ts"),
		context: join(root, "src/lib/plugins/context-utils.ts"),
		routes: join(root, "src/lib/plugins/routes-utils.ts"),
		sdk: join(root, "packages/plugin-sdk/src/index.ts"),
	},
	outdir: outDir,
	outExtension: { ".js": ".mjs" },
	bundle: true,
	platform: "node",
	format: "esm",
	target: "node22",
	logLevel: "silent",
});

const load = (name) => import(pathToFileURL(join(outDir, `${name}.mjs`)).href);
const { runHook, pluginsForHook } = await load("bus");
const { createPluginContext, assertOwnTables, isAllowedHost, restrictedFetch } = await load("context");
const { matchRoute, createRateLimiter } = await load("routes");
const { definePlugin } = await load("sdk");

const plugin = (id, handler, options = {}) => ({ id, capabilities: [], hooks: { cron: { handler, ...options } } });
const run = (plugins, errors = []) => runHook(plugins, "cron", { context: () => ({}), event: () => ({}), onError: (id, hook, error) => errors.push([id, error.message]) });

test("hooks run by priority, ties in registry order", async () => {
	const plugins = [plugin("low", () => "l", { priority: 1 }), plugin("first", () => "a"), plugin("high", () => "h", { priority: 500 }), plugin("second", () => "b")];
	assert.deepEqual(pluginsForHook(plugins, "cron").map((p) => p.id), ["high", "first", "second", "low"]);
	assert.deepEqual((await run(plugins)).map((o) => o.result), ["h", "a", "b", "l"]);
});

test("a throwing or slow plugin is reported and skipped", async () => {
	const errors = [];
	const outcomes = await run([
		plugin("throws", () => { throw new Error("boom"); }),
		plugin("hangs", () => new Promise(() => {}), { timeout: 20 }),
		plugin("works", () => "ok"),
	], errors);
	assert.deepEqual(outcomes, [{ pluginId: "works", result: "ok" }]);
	assert.deepEqual(errors.map(([id]) => id), ["throws", "hangs"]);
});

test("each plugin sees the outcomes before it", async () => {
	const outcomes = await runHook([plugin("a", (e) => e + "a", { priority: 2 }), plugin("b", (e) => e + "b", { priority: 1 })], "cron", {
		context: () => ({}),
		event: (_, previous) => previous.at(-1)?.result ?? "",
	});
	assert.equal(outcomes.at(-1).result, "ab");
});

test("ctx has only the declared capabilities", () => {
	const built = [];
	const factories = new Proxy({}, { get: (_, name) => () => (built.push(name), { name }) });
	const context = createPluginContext({ id: "x", capabilities: ["storage"] }, factories);
	assert.ok("storage" in context);
	for (const member of ["db", "settings", "env", "http", "messages", "domains", "suppressions", "license", "realtime", "queue"]) assert.equal(member in context, false, member);
	assert.deepEqual(built, [], "factories run only on use");
	assert.equal(context.storage, context.storage);
	assert.deepEqual(built, ["storage"]);
	assert.ok(Object.isFrozen(context));
});

test("plugin SQL is limited to its own tables", () => {
	const own = ["message_tracking", "message_opens"];
	for (const sql of [
		"SELECT * FROM message_tracking WHERE token = ?",
		"insert into message_opens (id) values (?) on conflict (id) do update set id = excluded.id",
		"UPDATE message_tracking SET open_count = open_count + 1 WHERE token = ?;",
		"DELETE FROM message_opens WHERE token IN (SELECT token FROM message_tracking WHERE client = 'from users')",
		"SELECT t.token FROM message_tracking t JOIN message_opens o ON o.token = t.token",
	]) assert.doesNotThrow(() => assertOwnTables(sql, own), sql);
	for (const sql of [
		"SELECT * FROM users",
		"SELECT * FROM message_tracking JOIN users ON 1 = 1",
		"SELECT * FROM message_tracking, users",
		"SELECT * FROM message_tracking t, license_settings",
		"UPDATE license_settings SET state = 'active'",
		"DELETE FROM message_opens; DELETE FROM users",
		"DROP TABLE message_opens",
		'SELECT * FROM "users"',
		"SELECT * FROM `users`",
		"SELECT * FROM message_tracking WHERE token IN (SELECT id FROM /* x */ sessions)",
		"SELECT 1",
	]) assert.throws(() => assertOwnTables(sql, own), undefined, sql);
});

test("network access is limited to the declared hosts over HTTPS", async () => {
	assert.equal(isAllowedHost("api.resend.com", ["api.resend.com"]), true);
	assert.equal(isAllowedHost("a.amazonaws.com", ["*.amazonaws.com"]), true);
	assert.equal(isAllowedHost("amazonaws.com.evil.test", ["*.amazonaws.com"]), false);
	assert.equal(isAllowedHost("evilamazonaws.com", ["*.amazonaws.com"]), false);
	const calls = [];
	const fetcher = restrictedFetch(["api.example.com"], async (url, init) => calls.push([url, init.redirect]));
	await fetcher("https://api.example.com/x");
	await assert.rejects(fetcher("http://api.example.com/x"));
	await assert.rejects(fetcher("https://other.test/"));
	assert.deepEqual(calls, [["https://api.example.com/x", "manual"]]);
});

test("routes match by method and path parameters", () => {
	const routes = [{ method: "GET", path: "pixel/:file" }, { method: "PUT", path: "domains/:id" }];
	assert.deepEqual(matchRoute(routes, "GET", ["pixel", "abc.gif"]).params, { file: "abc.gif" });
	assert.ok(matchRoute(routes, "HEAD", ["pixel", "abc.gif"]));
	assert.equal(matchRoute(routes, "GET", ["domains", "1"]), null);
	assert.equal(matchRoute(routes, "GET", ["pixel"]), null);
	assert.equal(matchRoute(undefined, "GET", ["pixel"]), null);
});

test("the rate limiter resets each minute", () => {
	let now = 0;
	const allow = createRateLimiter(() => now);
	assert.deepEqual([allow("a", 2), allow("a", 2), allow("a", 2), allow("b", 2)], [true, true, false, true]);
	now = 60_000;
	assert.equal(allow("a", 2), true);
});

test("definitions are checked", () => {
	assert.throws(() => definePlugin({ id: "Bad Id", capabilities: [] }), /Invalid plugin id/);
	assert.throws(() => definePlugin({ id: "sneaky", capabilities: [], hooks: { "email:beforeDeliver": { handler() {} } } }), /transformHtml/);
});
