import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { resolveDatabaseConfig } from "../src/db/dialect.ts";
import { buildDatabaseDriver, importViolation, parseListFile, patchesGlobals, satisfies, selectPlugins } from "../scripts/resolve-plugins-utils.mjs";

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
const { wantedPlugins, removalBlocker, nextListFile, serializeListFile } = await load("list");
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
	assert.throws(() => satisfies("1.2.3", "^1.0.0"), /Unsupported/);
});

test("without an app list every former core feature is built", () => {
	assert.throws(() => select({}), /ses requires aws/);
	const simple = catalog.map((plugin) => ({ ...plugin, requires: [] }));
	assert.deepEqual(selectPlugins({ catalog: simple, list: null, coreVersion: "1.0.0" }).ids, ["tracking", "ses"]);
});

test("presets", () => {
	assert.deepEqual(select({ preset: "full" }).ids, ["tracking", "aws", "ses", "extra"]);
	assert.deepEqual(select({ preset: "minimal", list: { include: ["extra"], app: null } }).ids, ["extra"]);
	assert.throws(() => select({ preset: "bogus" }), /Unknown plugin preset/);
});

test("the app list wins, unknown ids warn, features it never checked stay", () => {
	const list = { include: ["extra"], app: { known: ["tracking", "gone"], plugins: ["gone", "aws"] } };
	const { ids, warnings } = select({ list });
	assert.deepEqual(ids, ["aws", "ses", "extra"]);
	assert.equal(warnings.length, 1);
	assert.throws(() => select({ list: { include: ["typo"], app: null } }), /not a known plugin/);
});

test("incompatible plugins fail the build", () => {
	assert.throws(() => selectPlugins({ catalog, preset: "full", list: null, coreVersion: "9.0.0" }), /supports Mailflare/);
});

test("list file parsing", () => {
	assert.deepEqual(parseListFile("{}"), { include: [], app: null });
	assert.throws(() => parseListFile("[]"));
	assert.throws(() => parseListFile('{"include":"x"}'));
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

test("wanted plugins: usage, choices and requirements", () => {
	assert.deepEqual(wantedPlugins(available, used("ses"), new Map()), ["aws", "ses"]);
	assert.deepEqual(wantedPlugins(available, used("tracking"), new Map([["tracking", "remove"]])), []);
	assert.deepEqual(wantedPlugins(available, used("ses"), new Map([["ses", "remove"]])), ["aws", "ses"], "a connector in use is kept");
	assert.deepEqual(wantedPlugins(available, new Map(), new Map([["ses", "install"]])), ["aws", "ses"]);
});

test("removal blockers", () => {
	assert.equal(removalBlocker("aws", available, new Map(), ["aws", "ses"]), "SES needs this plugin");
	assert.equal(removalBlocker("ses", available, used("ses"), ["aws", "ses"]), "ses in use");
	assert.equal(removalBlocker("tracking", available, used("tracking"), ["tracking"]), null);
	assert.match(removalBlocker("nope", available, new Map(), []), /not in the catalog/);
});

test("the next list keeps the admin's include", () => {
	const next = nextListFile({ include: ["mine"], app: { known: [], plugins: ["old"] } }, available, ["ses", "aws"]);
	assert.deepEqual(next, { include: ["mine"], app: { known: ["aws", "ses", "tracking"], plugins: ["aws", "ses"] } });
	assert.deepEqual(parseListFile(serializeListFile(next)).include, ["mine"]);
});

test("the list is never committed to the source repository or without a token", () => {
	assert.ok("reason" in repositoryTarget({}));
	assert.ok("reason" in repositoryTarget({ GITHUB_UPDATE_TOKEN: "t", GITHUB_UPDATE_REPO: "HieuNC229/mailflare" }));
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
	assert.throws(() => driver({ MAILFLARE_DB_DRIVER: "oracle" }), /Unsupported/);
	assert.deepEqual(select({ preset: "minimal", required: ["extra"] }).ids, ["extra"]);
});
