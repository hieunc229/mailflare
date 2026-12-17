import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { resolveDatabaseConfig } from "../src/db/dialect.ts";
import { buildDatabaseDriver, dependencyMap, importViolation, parseListFile, patchesGlobals, satisfies, selectPlugins, storageRequired, validateCatalog } from "../scripts/resolve-plugins-utils.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = mkdtempSync(join(root, "tests", ".tmp-plugin-list-"));
after(() => rmSync(outDir, { recursive: true, force: true }));

await build({
	entryPoints: { list: join(root, "src/lib/plugins/list-utils.ts"), github: join(root, "src/lib/plugins/github-list.ts") },
	outdir: outDir,
	outExtension: { ".js": ".mjs" },
	bundle: true,
	platform: "node",
	format: "esm",
	target: "node22",
	logLevel: "silent",
});
const load = (name) => import(pathToFileURL(join(outDir, `${name}.mjs`)).href);
const { usedConnectors, removalBlocker, addMissingPlugins, serializeListFile, renameMap } = await load("list");
const { repositoryTarget, readListFile, writeListFile } = await load("github");

const catalog = [
	{ id: "tracking", legacy: true, requires: [], mailflare: ">=0.1.0 <9.0.0" },
	{ id: "aws", legacy: false, requires: [] },
	{ id: "ses", legacy: true, requires: ["aws"] },
	{ id: "extra", legacy: false, requires: [] },
];
const select = (options) => selectPlugins({ catalog, coreVersion: "1.0.0", list: null, preset: undefined, ...options });

test("version ranges", () => {
	assert.equal(satisfies("1.2.3", ">=1.0.0 <2.0.0"), true);
	assert.equal(satisfies("2.0.0", ">=1.0.0 <2.0.0"), false);
	assert.equal(satisfies("1.2.3", "1.2.3"), true);
	assert.throws(() => satisfies("1.2.3", "bogus"), /Unsupported/);
	assert.equal(satisfies("1.9.0", "^1.2.0"), true);
	assert.equal(satisfies("2.0.0", "^1.2.0"), false);
	assert.equal(satisfies("1.1.9", "^1.2.0"), false);
	assert.equal(satisfies("0.6.5", "^0.6.0"), true);
	assert.equal(satisfies("0.7.0", "^0.6.0"), false);
	assert.equal(satisfies("1.2.9", "~1.2.0"), true);
	assert.equal(satisfies("1.3.0", "~1.2.0"), false);
	assert.equal(satisfies("9.9.9", undefined), true, "a missing range is compatible");
	assert.equal(satisfies("9.9.9", "*"), true);
});

test("without a list everything is built, so nothing the admin chose can disappear", () => {
	assert.deepEqual(select({}).ids, ["tracking", "aws", "ses", "extra"]);
	assert.deepEqual(select({ list: { plugins: [] } }).ids, ["tracking", "aws", "ses", "extra"]);
});

test("the legacy preset builds the former core features only", () => {
	assert.throws(() => select({ preset: "legacy" }), /ses requires aws/);
	const simple = catalog.map((plugin) => ({ ...plugin, requires: [] }));
	assert.deepEqual(selectPlugins({ catalog: simple, list: null, preset: "legacy", coreVersion: "1.0.0" }).ids, ["tracking", "ses"]);
});

test("presets", () => {
	assert.deepEqual(select({ preset: "full" }).ids, ["tracking", "aws", "ses", "extra"]);
	// A preset decides the build on its own: the plugins in mailflare.config.json apply only when no preset is set.
	assert.deepEqual(select({ preset: "minimal", list: { plugins: ["extra"] } }).ids, []);
	assert.deepEqual(select({ list: { plugins: ["extra"] } }).ids, ["extra"]);
	assert.throws(() => select({ preset: "bogus" }), /Unknown plugin preset/);
});

test("a plugin list builds exactly those plugins, and an unknown id only warns", () => {
	const list = { plugins: ["gone", "aws", "ses", "extra"] };
	const { ids, warnings } = select({ list });
	assert.deepEqual(ids, ["aws", "ses", "extra"]);
	assert.equal(warnings.length, 1);
	assert.deepEqual(select({ list: { plugins: ["typo"] } }).ids, []);
});

test("incompatible plugins fail the build", () => {
	assert.throws(() => selectPlugins({ catalog, preset: "full", list: null, coreVersion: "9.0.0" }), /supports Mailflare/);
});

test("list file parsing", () => {
	assert.deepEqual(parseListFile("{}"), { plugins: [], entries: [] });
	assert.deepEqual(parseListFile('{"plugins":{}}'), { plugins: [], entries: [] });
	assert.deepEqual(parseListFile('{"plugins":[]}'), { plugins: [], entries: [] });
	assert.equal(parseListFile('{"entry":"app-drive"}').entry, "app-drive");
	assert.deepEqual(JSON.parse(serializeListFile({ plugins: {} }, '{"entry":"app-drive","plugins":{"a":"1.0.0"}}')), { entry: "app-drive", plugins: {} }, "a rewrite keeps the entry");
	assert.throws(() => parseListFile("[]"));
	assert.throws(() => parseListFile('{"plugins":"x"}'));
});

test("import guard", () => {
	const options = { dependencies: ["zod", "@scope/pkg"], inside: true };
	assert.equal(importViolation("./a", options), null);
	assert.equal(importViolation("zod/v4", options), null);
	assert.equal(importViolation("@scope/pkg/x", options), null);
	assert.equal(importViolation("@mailflare/plugin-sdk/ui", options), null);
	assert.match(importViolation("../../x", { ...options, inside: false }), /outside/);
	assert.match(importViolation("@/db", options), /core code/);
	assert.match(importViolation("cloudflare:workers", options), /bindings/);
	assert.match(importViolation("left-pad", options), /not one of its dependencies/);
	assert.equal(patchesGlobals("globalThis.fetch = x"), true);
	assert.equal(patchesGlobals("Response.prototype.json = x"), true);
	assert.equal(patchesGlobals("if (globalThis.fetch === x) {}"), false);
});

const available = [
	{ id: "tracking", name: "Tracking", kind: "feature", requires: [] },
	{ id: "aws", name: "AWS", kind: "provider", requires: [] },
	{ id: "ses", name: "SES", kind: "sending", requires: ["aws"] },
];
const used = (...ids) => new Map(ids.map((id) => [id, { used: true, reason: `${id} in use` }]));

test("the job may add only connectors in use and what they require", () => {
	assert.deepEqual(usedConnectors(available, used("ses")), ["aws", "ses"]);
	assert.deepEqual(usedConnectors(available, used("tracking")), [], "a feature in use is not added");
	assert.deepEqual(usedConnectors(available, new Map()), []);
});

test("removal blockers", () => {
	assert.equal(removalBlocker("aws", available, new Map(), ["aws", "ses"]), "SES needs this plugin");
	assert.equal(removalBlocker("ses", available, used("ses"), ["aws", "ses"]), "ses in use");
	assert.equal(removalBlocker("tracking", available, used("tracking"), ["tracking"]), null);
	assert.match(removalBlocker("nope", available, new Map(), []), /not in the catalog/);
});

test("the job only adds what is in use and missing: every saved entry stays as it is", () => {
	const catalog = [
		{ id: "aws", version: "1.0.0" },
		{ id: "ses", version: "1.1.0", repository: "org/ses" },
		{ id: "video-y", version: "2.0.0", repository: "acme/video-y" },
	];
	const next = addMissingPlugins({ old: "1.0.0", aws: "0.9.0" }, ["ses", "aws", "video-y"], catalog, "org");
	assert.deepEqual(next, { plugins: { aws: "0.9.0", old: "1.0.0", ses: "1.1.0", "acme/video-y": "2.0.0" } }, "an entry the build does not know is not dropped");
	assert.deepEqual(parseListFile(serializeListFile(next), "org").plugins, ["aws", "old", "ses", "video-y"]);
	assert.equal(addMissingPlugins({ aws: "0.9.0", ses: "1.0.0" }, ["aws", "ses"], catalog, "org"), null, "nothing missing: the file is not touched, and versions stay");
	assert.equal(addMissingPlugins({ aws: "0.9.0" }, [], catalog, "org"), null, "a plugin that is not in use is never removed");
	assert.deepEqual(addMissingPlugins({ aws: null }, ["aws"], catalog, "org"), { plugins: { aws: "1.0.0" } }, "the first shape gets the build's versions");
	assert.deepEqual(addMissingPlugins(null, ["aws"], catalog, "org", ["ses"]), { plugins: { aws: "1.0.0", ses: "1.1.0" } }, "no list: the plugins of this build are written down");
	assert.equal(addMissingPlugins({ aws: "1.0.0" }, ["nope"], catalog, "org"), null, "only plugins the build has");
});

test("old names come from each plugin and from the built-in tracking rename", () => {
	assert.deepEqual(renameMap([{ id: "email-tracking" }, { id: "app-notes", oldNames: ["notes", "app-memo"] }]), { tracking: "email-tracking", notes: "app-notes", "app-memo": "app-notes" });
});

test("the list is never committed to the source repository or without a token", () => {
	assert.ok("reason" in repositoryTarget({}));
	assert.ok("reason" in repositoryTarget({ GITHUB_UPDATE_TOKEN: "t", GITHUB_UPDATE_REPO: "HieuNC229/mailflare" }));
	assert.ok("reason" in repositoryTarget({ GITHUB_UPDATE_TOKEN: "t", GITHUB_UPDATE_REPO: "CoworkInc/mailflare" }));
	assert.ok("reason" in repositoryTarget({ GITHUB_UPDATE_TOKEN: "t", GITHUB_UPDATE_REPO: "a/b/c" }));
	assert.equal(repositoryTarget({ GITHUB_UPDATE_TOKEN: "t", GITHUB_UPDATE_REPO: "me/mail" }).repository, "me/mail");
});

test("reading and writing the list file", async () => {
	const target = { token: "t", repository: "me/mail", ref: "main" };
	const calls = [];
	const encoded = Buffer.from('{"include":["é"]}').toString("base64");
	const ok = async (url, init) => {
		calls.push([url, init]);
		return Response.json({ content: encoded, sha: "abc" });
	};
	assert.deepEqual(await readListFile(target, ok), { text: '{"include":["é"]}', sha: "abc" });
	await writeListFile(target, "é", "abc", ok);
	assert.deepEqual(JSON.parse(calls[1][1].body), { message: "Update the Mailflare plugin list", content: Buffer.from("é").toString("base64"), sha: "abc", branch: "main" });

	const missingFile = async (url) => (url.includes("/contents/") ? new Response("{}", { status: 404 }) : Response.json({}));
	assert.equal(await readListFile(target, missingFile), null);
	const noAccess = async () => Response.json({ message: "Not Found" }, { status: 404 });
	await assert.rejects(readListFile(target, noAccess), /404/);
});

test("the database named at build time always gets its connector", () => {
	const driver = (env) => buildDatabaseDriver(env, resolveDatabaseConfig);
	assert.equal(driver({}), null);
	assert.equal(driver({ DATABASE_URL: "postgres://u:p@db.example.com/x" }), "node-postgres");
	assert.equal(driver({ TURSO_DATABASE_URL: "libsql://x.turso.io" }), "libsql");
	assert.equal(driver({ DATABASE_DRIVER: "tidb" }), "mysql2");
	assert.equal(driver({ MAILFLARE_DB_DRIVER: "neon" }), "neon");
	assert.equal(driver({ DATABASE_URL: "ftp://x" }), null);
	// A name that is not built in is a database plugin: the build asks for that connector.
	assert.equal(driver({ MAILFLARE_DB_DRIVER: "oracle" }), "oracle");
	assert.throws(() => driver({ MAILFLARE_DB_DRIVER: "Oracle DB!" }), /Unsupported/);
	assert.deepEqual(select({ preset: "minimal", required: ["extra"] }).ids, ["extra"]);
});

const apps = [
	{ id: "app-email", kind: "app", legacy: true, required: true, version: "1.0.0", requires: [], uses: { "app-contacts": "^1.0.0" } },
	{ id: "app-contacts", kind: "app", legacy: true, version: "1.0.0", requires: [] },
	{ id: "app-calendar", kind: "app", legacy: true, version: "1.2.0", requires: [], uses: { "app-email": "^2.0.0" } },
	{ id: "app-booking", kind: "app", legacy: true, version: "1.0.0", requires: { "app-calendar": "^1.0.0", "app-email": "^1.0.0" } },
	{ id: "app-calls", kind: "app", legacy: false, version: "1.0.0", requires: [] },
	{ id: "send-resend", kind: "provider", legacy: true, version: "1.0.0", requires: { "app-email": "^1.0.0" } },
];
const selectApps = (options) => selectPlugins({ catalog: apps, coreVersion: "1.0.0", list: null, preset: undefined, ...options });

test("dependencies are a list of ids or a map of ranges", () => {
	assert.deepEqual(dependencyMap(["a"]), { a: "*" });
	assert.deepEqual(dependencyMap({ a: "^1.0.0" }), { a: "^1.0.0" });
	assert.deepEqual(dependencyMap(undefined), {});
	assert.throws(() => dependencyMap("a"), /list of ids/);
	assert.throws(() => dependencyMap({ a: 1 }), /list of ids/);
});

test("an app may only require other apps, and hard dependencies have no cycle", () => {
	assert.throws(() => validateCatalog([{ id: "app-x", kind: "app", requires: ["send"] }, { id: "send", kind: "provider", requires: [] }]), /app may only require other apps/);
	assert.throws(() => validateCatalog([{ id: "a", kind: "app", requires: ["b"] }, { id: "b", kind: "app", requires: ["a"] }]), /cycle: a -> b -> a|cycle: b -> a -> b/);
	assert.throws(() => validateCatalog([{ id: "a", kind: "app", requires: ["ghost"] }]), /not a known plugin/);
	assert.doesNotThrow(() => validateCatalog(apps));
	assert.deepEqual(validateCatalog([{ id: "p", kind: "provider", requires: ["a"] }, { id: "a", kind: "app", requires: [] }]), undefined, "a plugin may require an app");
});

test("a build needs an app, and the smallest build gets the first one", () => {
	assert.deepEqual(selectApps({ preset: "minimal" }).ids, ["app-email"]);
	// A provider alone is not a build: with no app the build fails (its own requirement on Email is dropped here so that rule is the one that fires).
	const noApps = apps.map((app) => ({ ...app, required: false, legacy: false, ...(app.kind === "provider" ? { requires: [] } : {}) }));
	assert.throws(() => selectPlugins({ catalog: noApps, list: { plugins: ["send-resend"] }, coreVersion: "1.0.0" }), /at least one app/);
	// And a provider that needs the Email app fails on that first.
	assert.throws(() => selectPlugins({ catalog: apps.map((app) => ({ ...app, required: false, legacy: false })), list: { plugins: ["send-resend"] }, coreVersion: "1.0.0" }), /send-resend requires app-email/);
});

test("the Email app is optional, but a build needs a mail provider that can send", () => {
	const catalog = [
		{ id: "app-email", kind: "app", requires: [], app: { order: 10, href: "/inbox", labelKey: "a", icon: "I", routes: [], pages: [] } },
		{ id: "app-calendar", kind: "app", requires: [], app: { order: 20, href: "/calendar", labelKey: "b", icon: "C", routes: [], pages: [] } },
		{ id: "email-smtp", kind: "provider", requires: [], uses: { "app-email": "*" }, sends: true },
		{ id: "email-imap", kind: "provider", requires: [], uses: { "app-email": "*" } },
	];
	// A calendar-only build works as long as a provider can send system mail.
	assert.deepEqual(selectPlugins({ catalog, list: { plugins: ["app-calendar", "email-smtp"] }, coreVersion: "1.0.0" }).ids, ["app-calendar", "email-smtp"]);
	assert.throws(() => selectPlugins({ catalog, list: { plugins: ["app-calendar", "email-imap"] }, coreVersion: "1.0.0" }), /at least one mail provider/);
	assert.deepEqual(selectPlugins({ catalog, preset: "minimal", coreVersion: "1.0.0" }).ids, ["app-email", "email-smtp"]);
});

test("version ranges between items fail the build naming both sides, soft ones only warn", () => {
	const old = apps.map((app) => (app.id === "app-email" ? { ...app, version: "0.9.0" } : app));
	assert.throws(() => selectPlugins({ catalog: old, preset: "full", coreVersion: "1.0.0" }), /app-booking needs app-email \^1\.0\.0; this build has 0\.9\.0/);
	const { warnings } = selectApps({ preset: "full" });
	assert.equal(warnings.length, 1);
	assert.match(warnings[0], /app-calendar works better with app-email \^2\.0\.0/);
});

test("a hard range on the system fails the build", () => {
	assert.throws(() => selectPlugins({ catalog: [{ id: "app-email", kind: "app", required: true, mailflare: "^2.0.0", requires: [] }], preset: "full", coreVersion: "1.0.0" }), /supports Mailflare \^2\.0\.0, not 1\.0\.0/);
});

test("a build names one storage", () => {
	assert.equal(storageRequired({}), "storage-r2");
	assert.equal(storageRequired({ MAILFLARE_RUNTIME: "node" }), null);
	assert.equal(storageRequired({ VERCEL: "1" }), null);
	assert.equal(storageRequired({ MAILFLARE_STORAGE: "S3" }), null);
	assert.equal(storageRequired({ B2_BUCKET: "x" }), null);
});

const appCatalog = [
	{ id: "app-email", name: "Email", kind: "app", legacy: true, required: true, app: { menu: true }, requires: [] },
	{ id: "app-drive", name: "Drive", kind: "app", legacy: true, app: { menu: true }, requires: [] },
	{ id: "app-calls", name: "Video Calls", kind: "app", legacy: false, app: { menu: true }, requires: [] },
	{ id: "app-booking", name: "Booking", kind: "app", legacy: true, app: { menu: true }, requires: ["app-email"] },
	{ id: "send", name: "Send", kind: "provider", legacy: true, requires: ["app-email"] },
];

test("the job never adds an app, even one in use or a legacy one", () => {
	assert.deepEqual(usedConnectors(appCatalog, used("app-drive", "app-email")), []);
	assert.deepEqual(usedConnectors(appCatalog, used("send")), ["app-email", "send"], "a connector brings what it requires");
});

test("app removal rules", () => {
	const wanted = ["app-email", "app-drive", "app-booking"];
	assert.match(removalBlocker("app-email", appCatalog, new Map(), wanted), /required/);
	assert.equal(removalBlocker("app-drive", appCatalog, new Map(), wanted), null);
	assert.equal(removalBlocker("app-drive", appCatalog, used("app-drive"), wanted), "app-drive in use");
	assert.match(removalBlocker("app-drive", appCatalog, new Map(), ["app-drive"]), /At least one app/);
	// The Launcher only lists other apps, so it cannot be the one that stays.
	const launcher = { id: "app-launcher", name: "Launcher", kind: "app", app: {}, requires: [] };
	assert.match(removalBlocker("app-drive", [...appCatalog, launcher], new Map(), ["app-drive", "app-launcher"]), /At least one app/);
});

