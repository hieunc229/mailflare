import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { appAddressProblems, appPairProblems, validateApps } from "../scripts/resolve-plugins-utils.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = mkdtempSync(join(tmpdir(), "mailflare-address-clash-"));
after(() => rmSync(outDir, { recursive: true, force: true }));
await build({ entryPoints: { releases: join(root, "src/plugins/../lib/plugins/releases-utils.ts") }, outdir: outDir, outExtension: { ".js": ".mjs" }, bundle: true, platform: "node", format: "esm", target: "node22", logLevel: "silent" });
const { assessRelease, addressProblems, takenAddresses } = await import(pathToFileURL(join(outDir, "releases.mjs")).href);

const app = (id, over = {}) => ({ id, name: id, kind: "app", version: "1.0.0", requires: [], app: { href: `/${id}`, order: 1, routes: [], pages: [], ...over } });
const email = app("app-email", { href: "/inbox", pages: ["/sent"], routes: ["messages", "jmap", "well-known/jmap"] });
const core = { pages: [{ segments: ["login"], catchAll: false, file: "src/app/(auth)/login/page.tsx" }], api: [] };

test("a page cannot take the name an app already uses for its API routes", () => {
	assert.match(appPairProblems(email, app("app-x", { href: "/jmap" }))[0], /claims the page "\/jmap", but app app-email already uses "jmap"/);
	assert.match(appPairProblems(app("app-x", { href: "/messages/new" }), email)[0], /"messages"/);
	assert.deepEqual(appPairProblems(email, app("app-notes", { href: "/notes", routes: ["notes-api"] })), []);
	assert.throws(() => validateApps([email, app("app-x", { href: "/jmap" })]), /already uses "jmap"/);
	assert.doesNotThrow(() => validateApps([app("app-calls", { href: "/calls", routes: ["calls"] })]), "an app may use its own names for both");
});

test("first in, first served: the app that is there keeps the address, a newcomer is told", () => {
	const problems = appAddressProblems(app("app-x", { href: "/login" }), [email], core);
	assert.match(problems[0], /already serves \(src\/app\/\(auth\)\/login\/page.tsx\)/);
	assert.match(appAddressProblems(app("app-x", { href: "/sent" }), [email], core)[0], /both claim the page "\/sent"/);
	assert.deepEqual(appAddressProblems(app("app-x"), [email], core), []);
	assert.deepEqual(appAddressProblems(email, [email], core), [], "an app does not clash with itself, so a new release of it fits");
});

test("a release that takes a used address does not fit, and the screen says what is taken", () => {
	const catalog = { included: ["app-email"], coreAddresses: core, available: [email, app("app-notes", { href: "/notes" })] };
	const installed = catalog.available[1];
	const release = (claims) => ({ version: "1.1.0", tag: "v1.1.0", notes: "", publishedAt: null, mailflare: null, sdk: null, requires: {}, app: claims, migrations: [] });
	const assess = (claims) => assessRelease({ release: release(claims), installed, appliedMigration: null, all: catalog.available, coreVersion: "0.6.1", sdkVersion: "1.0.0", taken: takenAddresses(catalog) });
	const clash = assess({ href: "/jmap", pages: [], routes: [] });
	assert.equal(clash.fits, false);
	assert.match(clash.problems[0], /"\/jmap"/);
	assert.deepEqual(clash.options.map((option) => option.id), ["cancel"], "only cancel: another release does not change an address");
	assert.equal(assess({ href: "/notes", pages: ["/n"], routes: ["notes-api"] }).fits, true);
	assert.equal(assess(null).fits, true, "a release that says nothing about addresses is judged on what it says");
});

test("a catalog app that is not built yet is checked the same way", () => {
	const catalog = { included: ["app-email"], coreAddresses: core, available: [email, app("app-x", { href: "/login" })] };
	assert.match(addressProblems(catalog.available[1], takenAddresses(catalog))[0], /already serves/);
	assert.deepEqual(addressProblems({ id: "email-tracking", name: "Tracking", app: null }, takenAddresses(catalog)), [], "plugins that are not apps have no addresses");
});

test("the official apps fit next to each other", () => {
	const real = JSON.parse(readFileSync(join(root, "src/plugins/catalog.json"), "utf8"));
	const apps = real.available.filter((plugin) => plugin.kind === "app");
	for (const plugin of apps) assert.deepEqual(appAddressProblems(plugin, apps, real.coreAddresses), [], plugin.id);
});
