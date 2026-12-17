import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { scanCorePaths, validateAppPaths } from "../scripts/resolve-plugins-utils.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = mkdtempSync(join(tmpdir(), "mailflare-app-match-"));
after(() => rmSync(outDir, { recursive: true, force: true }));
await build({ entryPoints: { match: join(root, "src/plugins/app-match-utils.ts") }, outdir: outDir, outExtension: { ".js": ".mjs" }, bundle: true, platform: "node", format: "esm", target: "node22", logLevel: "silent" });
const { matchPattern, matchAppPage, matchAppRoute, isUnder } = await import(pathToFileURL(join(outDir, "match.mjs")).href);

test("an address picks the most specific screen of the app that owns it", () => {
	const apps = [{ id: "notes", paths: ["/notes", "/n"] }, { id: "other", paths: ["/notes/shared"] }];
	const screens = { notes: ["notes", "notes/[id]", "notes/new", "notes/[...rest]", "layout", "settings"], other: ["notes/shared", "layout"] };
	assert.deepEqual(matchAppPage(apps, screens, "/notes"), { app: "notes", key: "notes", params: {} });
	assert.deepEqual(matchAppPage(apps, screens, "/notes/new"), { app: "notes", key: "notes/new", params: {} }, "fixed text beats [id]");
	assert.deepEqual(matchAppPage(apps, screens, "/notes/a%20b"), { app: "notes", key: "notes/[id]", params: { id: "a b" } });
	assert.deepEqual(matchAppPage(apps, screens, "/notes/a/b"), { app: "notes", key: "notes/[...rest]", params: { rest: ["a", "b"] } });
	assert.equal(matchAppPage(apps, screens, "/notes/shared")?.app, "other", "the longer claim wins");
	assert.equal(matchAppPage(apps, screens, "/nothing"), null);
	assert.equal(matchAppPage(apps, screens, "/n/x"), null, "claimed, but no screen there");
	assert.equal(matchAppPage(apps, { notes: ["layout", "settings"] }, "/layout"), null, "layout and settings are not addresses");
});

test("patterns follow the folder rules of Next", () => {
	assert.deepEqual(matchPattern("a/[x]/c", "/a/1/c")?.params, { x: "1" });
	assert.equal(matchPattern("a/[x]", "/a"), null);
	assert.equal(matchPattern("a/[...r]", "/a"), null);
	assert.deepEqual(matchPattern("a/[[...r]]", "/a")?.params, {});
	assert.equal(matchPattern("a", "/a/b"), null);
	assert.equal(isUnder("/book", "/booking"), false);
	assert.equal(isUnder("/book", "/book/x"), true);
});

test("a handler is served only below the folders its app claims", () => {
	const keys = { notes: ["notes-api/items", "notes-api/items/[id]", "elsewhere/items"], other: ["other/[id]"] };
	const claims = { notes: ["notes-api"], other: ["other"] };
	assert.deepEqual(matchAppRoute(keys, claims, ["notes-api", "items", "7"]), { app: "notes", key: "notes-api/items/[id]", params: { id: "7" } });
	assert.equal(matchAppRoute(keys, claims, ["elsewhere", "items"]), null, "a key outside the claim is never served");
	assert.equal(matchAppRoute(keys, claims, ["nothing"]), null);
});

test("an app cannot take an address Mailflare serves itself", () => {
	const core = scanCorePaths(root);
	const app = (over) => ({ id: "app-x", kind: "app", name: "X", app: { href: "/x", order: 1, routes: [], pages: [], ...over } });
	assert.doesNotThrow(() => validateAppPaths([app({ routes: ["x-api"] })], core));
	for (const href of ["/login", "/settings/profile", "/admin", "/api", "/mcp", "/", "/icon-96.png", "/manifest.webmanifest", "/welcome"]) {
		assert.throws(() => validateAppPaths([app({ href })], core), /already serves/, href);
	}
	assert.throws(() => validateAppPaths([app({ pages: ["/updates/extra"] })], core), /already serves/);
	assert.throws(() => validateAppPaths([app({ routes: ["domains"] })], core), /already serves/);
	assert.throws(() => validateAppPaths([app({ routes: ["plugins/x"] })], core), /already serves/);
});

test("the official apps keep the addresses they have, and the general entries are not counted as core", () => {
	const core = scanCorePaths(root);
	const real = JSON.parse(readFileSync(join(root, "src/plugins/catalog.json"), "utf8")).available.filter((plugin) => plugin.kind === "app");
	assert.doesNotThrow(() => validateAppPaths(real, core));
	assert.ok(!core.pages.some((entry) => entry.file.includes("(apps)") || entry.file.includes(join("api", "[...path]"))), "the general page and API entries belong to the apps");
});

test("the general entries exist next to the thin ones", () => {
	assert.ok(existsSync(join(root, "src/app/(apps)/[...path]/page.tsx")));
	assert.match(readFileSync(join(root, "src/app/api/[...path]/route.ts"), "utf8"), /dispatchAppRoute\(/);
});

test("a new app opens by a manifest alone: nothing in src/app names it", () => {
	const directory = mkdtempSync(join(tmpdir(), "mailflare-new-app-"));
	after(() => rmSync(directory, { recursive: true, force: true }));
	mkdirSync(join(directory, "src/app/api"), { recursive: true });
	mkdirSync(join(directory, "src/app/(dashboard)/inbox"), { recursive: true });
	writeFileSync(join(directory, "src/app/page.tsx"), "export default function Page() { return null; }\n");
	writeFileSync(join(directory, "src/app/api/ping.ts"), "export {};\n");
	const core = scanCorePaths(directory);
	const notes = { id: "app-notes", kind: "app", name: "Notes", app: { href: "/notes", routes: ["notes-api"], pages: [] } };
	assert.doesNotThrow(() => validateAppPaths([notes], core));
	assert.throws(() => validateAppPaths([{ ...notes, app: { ...notes.app, href: "/" } }], core), /already serves/);
});
