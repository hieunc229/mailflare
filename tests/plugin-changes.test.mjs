import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import Database from "better-sqlite3";
import { DEFAULT_PLUGINS, oldNameMap, parseListFile, pluginDownloads, renameDependencies, requiredDownloads, requiredPluginProblems } from "../scripts/resolve-plugins-utils.mjs";
import { applyChanges, changedEntries, parseChanges } from "../scripts/plugin-changes-utils.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = mkdtempSync(join(root, "tests", ".tmp-plugin-changes-"));
after(() => rmSync(outDir, { recursive: true, force: true }));
await build({
	stdin: { contents: 'export * from "./src/lib/plugins/changes-utils"; export * from "./src/lib/plugins/plugin-index-utils"; export { moveStoredPluginId } from "./src/lib/plugins/rename";', resolveDir: root, loader: "ts" },
	outfile: join(outDir, "lib.mjs"),
	bundle: true,
	platform: "node",
	format: "esm",
	target: "node22",
	logLevel: "silent",
	alias: { "@": join(root, "src") },
	banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
});
const lib = await import(pathToFileURL(join(outDir, "lib.mjs")).href);

test("changes are checked: names, exact versions, no plugin both set and removed", () => {
	assert.deepEqual(parseChanges('{"set":{"app-x":"1.2.3"},"remove":["old"]}'), { set: { "app-x": "1.2.3" }, remove: ["old"] });
	assert.throws(() => parseChanges("not json"), /not valid JSON/);
	assert.throws(() => parseChanges('{"set":{"app-x":"^1.2.3"}}'), /exact version/);
	assert.throws(() => parseChanges('{"set":{"App X;rm":"1.0.0"}}'), /not a plugin name/);
	assert.throws(() => parseChanges('{"remove":["a b"]}'), /list of plugin names/);
	assert.throws(() => parseChanges('{"set":{"app-x":"1.0.0"},"remove":["app-x"]}'), /both set and removed/);
	assert.throws(() => parseChanges("{}"), /nothing to change/);
});

test("a change keeps the other settings and every other entry, and sorts by id", () => {
	const before = JSON.stringify({ entry: "app-launcher", plugins: { "app-b": "1.0.0", "app-a": "1.0.0", "app-d": "1.0.0" } });
	const { text, plugins } = applyChanges(before, { set: { "app-c": "2.0.0", "app-a": "1.1.0" }, remove: ["app-b"] });
	assert.deepEqual(plugins, { "app-a": "1.1.0", "app-c": "2.0.0", "app-d": "1.0.0" });
	assert.equal(JSON.parse(text).entry, "app-launcher");
	assert.deepEqual(changedEntries(JSON.parse(before).plugins, plugins).map((entry) => entry.id), ["app-a", "app-c"]);
});

test("a rename replaces the old entry in the same save, even under another name", () => {
	const { plugins } = applyChanges(JSON.stringify({ plugins: { tracking: "1.0.0", "acme/app-x": "1.0.0" } }), { set: { "email-tracking": "1.1.0", "app-x": "2.0.0" }, remove: ["tracking"] });
	assert.deepEqual(plugins, { "app-x": "2.0.0", "email-tracking": "1.1.0" });
});

test("an empty list means the starter set, so one change does not shrink the build to one plugin", () => {
	const { plugins } = applyChanges(JSON.stringify({ plugins: {} }), { set: { "app-new": "1.0.0" }, remove: ["calls-jitsi"] });
	assert.equal(plugins["app-new"], "1.0.0");
	assert.ok(!("calls-jitsi" in plugins));
	assert.equal(plugins["app-email"], DEFAULT_PLUGINS["app-email"]);
	assert.throws(() => applyChanges(JSON.stringify({ plugins: { "app-a": "1.0.0" } }), { set: {}, remove: ["app-a"] }), /at least one plugin/);
});

test("the workflow takes its inputs only through env and pushes without force", () => {
	const text = readFileSync(join(root, ".github/workflows/plugin-update.yml"), "utf8");
	const uses = text.split("\n").filter((line) => /\$\{\{\s*inputs\./.test(line) && !/^\s*description:/.test(line));
	assert.deepEqual(uses.map((line) => line.trim()), ["CHANGES: ${{ inputs.changes }}", "BASE: ${{ inputs.base }}"]);
	assert.match(text, /MAILFLARE_UPDATE_TOKEN/);
	assert.match(text, /workflow_dispatch/);
	assert.ok(!/--force|push -f|\+HEAD/.test(text));
});

test("a build downloads the starter set and what its list names", () => {
	assert.ok(requiredDownloads({}).includes("db-d1"));
	assert.ok(!requiredDownloads({ DATABASE_URL: "postgres://x" }).includes("db-d1"));
	const starter = pluginDownloads([], new Map(), DEFAULT_PLUGINS);
	assert.ok(starter["email-client"] && starter["app-email"], "no list: the starter set, email-client included");
	const listed = pluginDownloads(parseListFile('{"plugins":{"app-email":"1.0.0"}}').entries, new Map(), DEFAULT_PLUGINS, undefined, ["db-d1"]);
	assert.deepEqual(Object.keys(listed).sort(), Object.keys(DEFAULT_PLUGINS).sort(), "the whole starter set is downloaded; the list decides what is built");
	assert.equal(requiredPluginProblems([{ id: "app-email" }], ["db-d1"], ["postgres"]).length, 2);
	assert.match(requiredPluginProblems([{ id: "app-email" }], ["db-d1"])[0], /add it to "plugins" in mailflare\.config\.json/);
});

test("a dependency that names an old id is read as the new one; two claims on one old name stop the build", () => {
	const catalog = [{ id: "email-tracking", oldNames: ["tracking"] }, { id: "app-x", requires: ["tracking"], uses: { tracking: ">=1.0.0" } }];
	const fixed = renameDependencies(catalog);
	assert.deepEqual(fixed[1].requires, { "email-tracking": "*" });
	assert.deepEqual(fixed[1].uses, { "email-tracking": ">=1.0.0" });
	assert.throws(() => oldNameMap([{ id: "a", oldNames: ["z"] }, { id: "b", oldNames: ["z"] }]), /both claim/);
	assert.throws(() => oldNameMap([{ id: "a", oldNames: ["b"] }, { id: "b" }]), /plugin of its own/);
});

const entry = (id, extra = {}) => ({ id, name: id, kind: "feature", description: "", author: null, icon: null, repository: `coworkinc/plugin-${id}`, version: "1.0.0", publishedAt: null, notes: "", mailflare: null, sdk: null, requires: {}, oldNames: [], app: null, ...extra });
const plugin = (id, extra = {}) => ({ id, name: id, description: null, version: "1.0.0", kind: "feature", legacy: false, requires: [], capabilities: [], repository: `coworkinc/plugin-${id}`, ...extra });
const emailApp = () => plugin("app-email", { kind: "app", app: { href: "/inbox", pages: [], routes: [], menu: true } });
const base = (over) => ({ installed: [emailApp(), plugin("email-tracking")], included: ["app-email", "email-tracking"], listed: new Map(), usage: new Map(), coreVersion: "1.0.0", sdkVersion: "1.0.0", core: { pages: [], api: [] }, organization: "coworkinc", ...over });
const listOf = (...entries) => new Map(entries.map((item) => [item.id, item]));

test("the plugin list is untrusted text: cleaned, cut, and unusable entries left out", () => {
	const parsed = lib.parsePluginIndex({ format: 1, plugins: [{ id: "good", repository: "coworkinc/plugin-good", version: "v1.0.0", name: "Go\u0000od".repeat(100), icon: "javascript:alert(1)", kind: "weird", oldNames: ["old", "Bad Name", "good"], description: 5 }, { id: "../etc", repository: "x/y", version: "1.0.0" }, { id: "no-version", repository: "a/b" }] });
	assert.deepEqual([...parsed.keys()], ["good"]);
	const good = parsed.get("good");
	assert.equal(good.icon, null);
	assert.equal(good.kind, "feature");
	assert.ok(good.name.length <= 80 && !good.name.includes("\u0000"));
	assert.deepEqual(good.oldNames, ["old"]);
	assert.equal(good.description, "");
	assert.equal(lib.parsePluginIndex({ format: 2, plugins: [] }), null);
});

test("a plugin is found by its id, or by an old name when it is an official plugin", () => {
	const index = listOf(entry("email-tracking", { oldNames: ["tracking"] }));
	assert.equal(lib.libraryMatch(index, { id: "tracking", repository: "coworkinc/plugin-tracking" }, "coworkinc")?.renamed, true);
	assert.equal(lib.libraryMatch(index, { id: "tracking", repository: "acme/tracking" }, "coworkinc"), null, "someone else's plugin is never replaced");
	assert.equal(lib.libraryMatch(index, { id: "email-tracking", repository: "coworkinc/plugin-email-tracking" }, "coworkinc")?.renamed, false);
	assert.equal(lib.libraryMatch(listOf(entry("tracking"), entry("email-tracking", { oldNames: ["tracking"] })), { id: "tracking", repository: "coworkinc/plugin-tracking" }, "coworkinc")?.renamed, false, "a live id is never an old name");
});

test("installing a plugin together with the one it needs is judged as a whole", () => {
	const listed = listOf(entry("app-notes", { kind: "app", requires: { "app-dep": ">=1.0.0" }, app: { href: "/notes", pages: [], routes: ["notes"] } }), entry("app-dep", { kind: "app", app: { href: "/dep", pages: [], routes: [] } }));
	const plan = lib.planChanges(base({ listed, request: { action: "install", ids: ["app-notes"] } }));
	assert.deepEqual(plan.problems, []);
	assert.deepEqual(plan.set.map((item) => [item.id, item.neededBy]), [["app-notes", null], ["app-dep", "app-notes"]]);
	assert.deepEqual(Object.keys(plan.changes.set).sort(), ["app-dep", "app-notes"]);
	assert.equal(lib.canSave(plan), true);
	const missing = lib.planChanges(base({ listed: listOf(listed.get("app-notes")), request: { action: "install", ids: ["app-notes"] } }));
	assert.match(missing.problems[0], /needs app-dep, which is not in the plugin list/);
});

test("what does not fit is named: Mailflare version, SDK, dependency range and address", () => {
	const listed = listOf(entry("app-new", { kind: "app", mailflare: ">=2.0.0", sdk: "^9.0.0", app: { href: "/inbox", pages: [], routes: [] } }));
	const plan = lib.planChanges(base({ listed, request: { action: "install", ids: ["app-new"] } }));
	assert.ok(plan.problems.some((problem) => /needs Mailflare >=2\.0\.0; this is 1\.0\.0/.test(problem)));
	assert.ok(plan.problems.some((problem) => /plugin SDK/.test(problem)));
	assert.ok(plan.problems.length >= 3, "the address clash with the Email app is listed too");
	assert.equal(lib.canSave(plan), false);
	const range = lib.planChanges(base({ installed: [emailApp(), plugin("email-tracking", { requires: ["app-email"], requiresRanges: { "app-email": "^1.0.0" } })], listed: listOf(entry("app-email", { kind: "app", version: "2.0.0", app: { href: "/inbox", pages: [], routes: [] } })), request: { action: "update", ids: ["app-email"] } }));
	assert.ok(range.problems.some((problem) => /email-tracking needs app-email \^1\.0\.0; this would be 2\.0\.0/.test(problem)));
});

test("an update shows a rename as an update and replaces the entry; fixed ids are refused", () => {
	const listed = listOf(entry("email-tracking", { version: "1.1.0", oldNames: ["tracking"] }));
	const old = base({ installed: [emailApp(), plugin("tracking")], included: ["app-email", "tracking"], listed });
	const plan = lib.planChanges({ ...old, request: { action: "update", ids: ["tracking"] } });
	assert.deepEqual(plan.problems, []);
	assert.deepEqual(plan.changes, { set: { "email-tracking": "1.1.0" }, remove: ["tracking"] });
	assert.equal(plan.set[0].renamedFrom, "tracking");
	// No id is fixed: the main apps can be renamed too.
	const app = lib.planChanges(base({ listed: listOf(entry("app-mail", { oldNames: ["app-email"], kind: "app" })), request: { action: "update", ids: ["app-email"] } }));
	assert.deepEqual(app.skipped, []);
	assert.equal(app.set[0].renamedFrom, "app-email");
	const same = lib.planChanges(base({ listed: listOf(entry("email-tracking")), request: { action: "update", ids: ["email-tracking"] } }));
	assert.match(same.skipped[0].reason, /newest/);
});

test("removal is refused for what others need, what is required and connectors in use", () => {
	const installed = [plugin("app-email", { kind: "app", required: true, app: { href: "/inbox", pages: [], routes: [], menu: true } }), plugin("email-ses", { kind: "sending" }), plugin("email-tracking", { requires: ["email-ses"] })];
	const input = base({ installed, included: installed.map((item) => item.id) });
	const needed = lib.planChanges({ ...input, request: { action: "remove", ids: ["email-ses"] } });
	assert.match(needed.problems[0], /email-tracking needs this plugin/);
	const both = lib.planChanges({ ...input, request: { action: "remove", ids: ["email-ses", "email-tracking"] } });
	assert.deepEqual(both.problems, [], "removed together, the dependent goes too");
	assert.match(lib.planChanges({ ...input, request: { action: "remove", ids: ["app-email"] } }).problems[0], /required/);
	const used = new Map([["email-ses", { used: true, reason: "a domain sends with it" }]]);
	assert.deepEqual(lib.planChanges({ ...input, usage: used, request: { action: "remove", ids: ["email-tracking"] } }).problems, []);
	assert.match(lib.planChanges({ ...input, usage: used, request: { action: "remove", ids: ["email-ses", "email-tracking"] } }).problems[0], /domain sends/);
});

test("a dependency the build has under an old id is renamed, not installed a second time", () => {
	const listed = listOf(entry("app-notes", { kind: "app", requires: { "email-tracking": ">=1.0.0" }, app: { href: "/notes", pages: [], routes: ["notes"] } }), entry("email-tracking", { version: "1.1.0", oldNames: ["tracking"] }));
	const input = base({ installed: [emailApp(), plugin("tracking")], included: ["app-email", "tracking"], listed });
	const plan = lib.planChanges({ ...input, request: { action: "install", ids: ["app-notes"] } });
	assert.deepEqual(plan.problems, []);
	assert.deepEqual(plan.changes.remove, ["tracking"]);
	assert.deepEqual(Object.keys(plan.changes.set).sort(), ["app-notes", "email-tracking"]);
	assert.equal(plan.set.find((item) => item.id === "email-tracking").renamedFrom, "tracking");
});

test("a plugin with data outside the starter set cannot be removed while keeping its data, which nothing would find again", () => {
	const installed = [emailApp(), plugin("app-extra", { kind: "app", tables: ["extra_rows"], app: { href: "/extra", pages: [], routes: [], menu: true } })];
	const input = base({ installed, included: ["app-email", "app-extra"], usage: new Map([["app-extra", { used: true, reason: "has rows" }]]) });
	const kept = lib.planChanges({ ...input, request: { action: "remove", ids: ["app-extra"] } });
	assert.equal(kept.problems.length, 1);
	assert.equal(lib.canSave(kept), false);
	assert.deepEqual(kept.remove.map((item) => item.id), ["app-extra"], "still listed, so the screen can offer to delete the data");
	assert.deepEqual(lib.planChanges({ ...input, request: { action: "remove", ids: ["app-extra"], keepData: { "app-extra": false } } }).problems, []);
});

test("removing an app keeps its data by default and deletes it only when asked", () => {
	const installed = [emailApp(), plugin("app-drive", { kind: "app", tables: ["drive_files"], app: { href: "/drive", pages: [], routes: [], menu: true } })];
	const input = base({ installed, included: ["app-email", "app-drive"], usage: new Map([["app-drive", { used: true, reason: "has files" }]]) });
	assert.equal(lib.planChanges({ ...input, request: { action: "remove", ids: ["app-drive"] } }).remove[0].keepData, true);
	assert.equal(lib.planChanges({ ...input, request: { action: "remove", ids: ["app-drive"], keepData: { "app-drive": false } } }).remove[0].keepData, false);
});

test("moving what is stored under an old plugin id is safe to run twice and never overwrites the new id", async () => {
	const sqlite = new Database(":memory:");
	sqlite.exec(`CREATE TABLE plugin_states (plugin_id TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1);
		CREATE TABLE plugin_migrations (plugin_id TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (plugin_id, name));
		CREATE TABLE plugin_records (id TEXT PRIMARY KEY, plugin_id TEXT NOT NULL, collection TEXT NOT NULL, record_id TEXT NOT NULL, data TEXT);
		INSERT INTO plugin_states VALUES ('tracking', 0);
		INSERT INTO plugin_migrations VALUES ('tracking', '0000_baseline'), ('tracking', '0001_a'), ('email-tracking', '0001_a');
		INSERT INTO plugin_records VALUES ('tracking/c/1', 'tracking', 'c', '1', 'old'), ('tracking/c/2', 'tracking', 'c', '2', 'old'), ('email-tracking/c/2', 'email-tracking', 'c', '2', 'new');`);
	const db = { prepare: (sql) => { const statement = sqlite.prepare(sql); return { bind: (...params) => ({ first: async () => statement.get(...params) ?? null, all: async () => ({ results: statement.all(...params) }), run: async () => statement.run(...params) }) }; } };
	await lib.moveStoredPluginId(db, "tracking", "email-tracking");
	await lib.moveStoredPluginId(db, "tracking", "email-tracking");
	assert.deepEqual(sqlite.prepare("SELECT plugin_id, enabled FROM plugin_states").all(), [{ plugin_id: "email-tracking", enabled: 0 }]);
	assert.deepEqual(sqlite.prepare("SELECT plugin_id, name FROM plugin_migrations ORDER BY name").all().map((row) => `${row.plugin_id}/${row.name}`), ["email-tracking/0000_baseline", "email-tracking/0001_a"]);
	assert.deepEqual(sqlite.prepare("SELECT id, plugin_id, data FROM plugin_records ORDER BY id").all(), [{ id: "email-tracking/c/1", plugin_id: "email-tracking", data: "old" }, { id: "email-tracking/c/2", plugin_id: "email-tracking", data: "new" }]);
});
