import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = mkdtempSync(join(root, "tests", ".tmp-releases-"));
after(() => rmSync(outDir, { recursive: true, force: true }));
await build({
	stdin: { contents: 'export * from "./src/lib/plugins/releases-utils"; export { fetchPluginReleases } from "./src/lib/plugins/releases"; export { nextListFile, withPluginVersion, PLUGIN_ORGANIZATION } from "./src/lib/plugins/list-utils";', resolveDir: root, loader: "ts" },
	outfile: join(outDir, "releases.mjs"),
	bundle: true,
	platform: "node",
	format: "esm",
	target: "node22",
	logLevel: "silent",
	alias: { "@": join(root, "src") },
	banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
});
const lib = await import(pathToFileURL(join(outDir, "releases.mjs")).href);

const installed = { id: "app-x", name: "X", version: "1.0.0" };
const all = [installed, { id: "app-calendar", name: "Calendar", version: "1.0.0" }];
const release = (overrides = {}) => ({ version: "1.1.0", tag: "v1.1.0", notes: "Adds things", publishedAt: null, mailflare: ">=0.5.0", sdk: "^1.0.0", requires: {}, migrations: ["0000_baseline", "0001_a"], ...overrides });
const assess = (overrides, appliedMigration = "0001_a", coreVersion = "0.5.8") => lib.assessRelease({ release: release(overrides), installed, appliedMigration, all, coreVersion, sdkVersion: "1.0.0" });
const ids = (assessment) => assessment.options.map((option) => option.id);

test("a release that fits can be installed, the recommended option first", () => {
	const upgrade = assess({});
	assert.equal(upgrade.direction, "upgrade");
	assert.equal(upgrade.fits, true);
	assert.deepEqual(ids(upgrade), ["upgrade", "cancel"]);
	assert.equal(upgrade.options[0].recommended, true);
	assert.equal(upgrade.notes, "Adds things");
});

test("a release that needs a newer Mailflare or plugin says which, by name, and offers to update first", () => {
	const core = assess({ mailflare: ">=0.6.0" });
	assert.equal(core.fits, false);
	assert.deepEqual(core.problems, ["Needs Mailflare >=0.6.0; this is 0.5.8"]);
	assert.deepEqual(ids(core), ["update-core-first", "cancel"]);
	const dependency = assess({ requires: { "app-calendar": ">=2.0.0" } });
	assert.deepEqual(dependency.problems, ["Needs Calendar >=2.0.0; this is 1.0.0"]);
	assert.deepEqual(ids(dependency), ["update-dependency-first", "cancel"]);
	assert.deepEqual(assess({ requires: { "app-missing": "*" } }).problems, ["Needs app-missing, which is not installed"]);
	assert.match(assess({ sdk: "^2.0.0" }).problems[0], /plugin SDK \^2\.0\.0; this is 1\.0\.0/);
});

test("going back warns when the older release does not know a migration that was applied here", () => {
	const down = lib.assessRelease({ release: release({ version: "0.9.0", migrations: ["0000_baseline"] }), installed, appliedMigration: "0001_a", all, coreVersion: "0.5.8", sdkVersion: "1.0.0" });
	assert.equal(down.direction, "downgrade");
	assert.match(down.warning, /does not know it\. The newer columns stay in the database and are ignored/);
	assert.deepEqual(ids(down), ["stay", "downgrade-anyway", "restore-backup", "cancel"]);
	assert.equal(down.options[0].recommended, true);
	const clean = lib.assessRelease({ release: release({ version: "0.9.0", migrations: ["0000_baseline", "0001_a"] }), installed, appliedMigration: "0001_a", all, coreVersion: "0.5.8", sdkVersion: "1.0.0" });
	assert.equal(clean.warning, null);
	assert.deepEqual(ids(clean), ["downgrade", "cancel"]);
});

test("only an upgrade or a downgrade option changes anything", () => {
	assert.deepEqual(lib.GOES_AHEAD.sort(), ["downgrade", "downgrade-anyway", "upgrade"]);
});

test("a build older than the version that last ran the install step is warned about", () => {
	assert.match(lib.rollbackWarning({ id: "x", name: "X", version: "1.0.0" }, "1.2.0"), /install step will not run again/);
	assert.equal(lib.rollbackWarning({ id: "x", name: "X", version: "1.2.0" }, "1.2.0"), null);
	assert.equal(lib.rollbackWarning({ id: "x", name: "X", version: "1.2.0" }, null), null);
	assert.equal(lib.versionOfTag("v1.2.3"), "1.2.3");
	assert.equal(lib.versionOfTag("nightly"), null);
});

test("releases are read from the repository: drafts and prereleases left out, each with its manifest ranges and migration files", async () => {
	const answers = {
		"https://api.github.com/repos/acme/app-x/releases?per_page=16": [
			{ tag_name: "v1.1.0", body: "Notes", draft: false, prerelease: false, published_at: "2026-01-02T00:00:00Z" },
			{ tag_name: "v1.2.0-rc1", body: "", draft: false, prerelease: true, published_at: null },
			{ tag_name: "v9.9.9", body: "", draft: true, prerelease: false, published_at: null },
			{ tag_name: "nightly", body: "", draft: false, prerelease: false, published_at: null },
		],
		"https://raw.githubusercontent.com/acme/app-x/v1.1.0/package.json": { version: "1.1.0", mailflare: { mailflare: ">=0.5.0", sdk: "^1.0.0", requires: { "app-calendar": ">=1.0.0" } } },
		"https://api.github.com/repos/acme/app-x/git/trees/v1.1.0?recursive=1": { tree: [{ path: "migrations/sqlite/0001_a.sql" }, { path: "migrations/sqlite/0000_baseline.sql" }, { path: "src/index.ts" }] },
	};
	const fetcher = async (url) => (url in answers ? new Response(JSON.stringify(answers[url])) : new Response("{}", { status: 404 }));
	const result = await lib.fetchPluginReleases("acme/app-x", fetcher);
	assert.equal(result.error, null);
	assert.deepEqual(result.releases, [{ version: "1.1.0", tag: "v1.1.0", notes: "Notes", publishedAt: "2026-01-02T00:00:00Z", mailflare: ">=0.5.0", sdk: "^1.0.0", requires: { "app-calendar": ">=1.0.0" }, migrations: ["0000_baseline", "0001_a"] }]);
	const down = await lib.fetchPluginReleases("acme/app-x", async () => new Response("{}", { status: 500 }));
	assert.equal(down.error, "The releases could not be read");
});

test("the list file keeps each chosen version when the app rewrites it, and a release changes only its plugin", () => {
	const catalog = [{ id: "app-x", version: "1.0.0", repository: "acme/app-x" }, { id: "app-y", version: "1.0.0" }];
	assert.deepEqual(lib.nextListFile({ "acme/app-x": "1.1.0" }, ["app-x", "app-y"], catalog, "org").plugins, { "acme/app-x": "1.1.0", "app-y": "1.0.0" });
	assert.deepEqual(lib.withPluginVersion({ "app-y": "1.0.0" }, catalog[0], "1.2.0", catalog, "org").plugins, { "app-y": "1.0.0", "acme/app-x": "1.2.0" });
	assert.deepEqual(lib.withPluginVersion({ "acme/app-x": "1.1.0" }, catalog[0], "1.0.0", catalog, "org").plugins, { "acme/app-x": "1.0.0" }, "going back keeps the name");
	assert.deepEqual(lib.withPluginVersion(null, { id: "app-z", version: "1.0.0", repository: "org/app-z" }, "1.1.0", catalog, "org").plugins, { "app-z": "1.1.0" }, "the main organization needs no owner");
});

test("the app and the build agree on the main organization", async () => {
	const { PLUGIN_ORGANIZATION } = await import("../scripts/resolve-plugins-utils.mjs");
	assert.equal(lib.PLUGIN_ORGANIZATION, PLUGIN_ORGANIZATION);
});
