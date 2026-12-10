import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { importViolation, parseListFile, parsePinnedPlugins, validatePins, validateSdkRanges } from "../scripts/resolve-plugins-utils.mjs";
import { fetchPinnedPlugins } from "../scripts/fetch-plugins-utils.mjs";

const scratch = mkdtempSync(join(tmpdir(), "mailflare-pins-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

const app = { dependencies: [], inside: false, app: true, coreDependencies: ["zod"], own: "@mailflare/plugin-app-x" };

test("an isolated app may use the SDK only: no core code, no other app", () => {
	assert.equal(importViolation("@/lib/ids", { ...app, isolated: false }), null, "apps not yet moved still use the system layer");
	assert.match(importViolation("@/lib/ids", { ...app, isolated: true }), /isolated app uses the plugin SDK only/);
	assert.equal(importViolation("@mailflare/plugin-sdk", { ...app, isolated: true }), null);
	assert.equal(importViolation("./local", { ...app, isolated: true, inside: true }), null);
});

test("no app imports another app, isolated or not; its own package name is fine", () => {
	assert.match(importViolation("@mailflare/plugin-app-calendar", app), /another app/);
	assert.match(importViolation("@mailflare/plugin-app-calendar/routes", { ...app, isolated: true }), /another app/);
	assert.equal(importViolation("@mailflare/plugin-app-x/routes", { ...app, dependencies: ["@mailflare/plugin-app-x"] }), null);
	assert.match(importViolation("@/lib/ids", { ...app, app: false }), /imports core code/);
});

test("the list file pins plugins to a repository and one exact version", () => {
	assert.deepEqual(parseListFile(JSON.stringify({ include: [], plugins: { "app-x": { repo: "acme/app-x", version: "1.2.3" } } })).plugins, { "app-x": { repo: "acme/app-x", version: "1.2.3" } });
	assert.deepEqual(parseListFile(JSON.stringify({ include: [] })).plugins, {});
	for (const bad of [{ "app-x": { repo: "acme/app-x", version: "^1.2.3" } }, { "app-x": { repo: "https://evil/x", version: "1.0.0" } }, { "App X": { repo: "a/b", version: "1.0.0" } }, { "app-x": { repo: "a/b" } }, []]) assert.throws(() => parsePinnedPlugins(bad));
});

test("a pin needs the fetched package at exactly that version; an SDK range must fit", () => {
	const catalog = [{ id: "app-x", version: "1.2.3", sdk: "^1.0.0" }];
	validatePins(catalog, { "app-x": { repo: "a/b", version: "1.2.3" } });
	assert.throws(() => validatePins(catalog, { "app-x": { repo: "a/b", version: "1.2.4" } }), /pins app-x at 1\.2\.4/);
	assert.throws(() => validatePins(catalog, { "app-y": { repo: "a/b", version: "1.0.0" } }), /was not fetched/);
	validateSdkRanges(catalog, "1.4.0");
	assert.throws(() => validateSdkRanges(catalog, "2.0.0"), /needs plugin SDK \^1\.0\.0; this build has 2\.0\.0/);
});

function makeRepository(base, name, versions, id = "app-demo") {
	const directory = join(base, "acme", `${name}.git`);
	mkdirSync(directory, { recursive: true });
	const git = (...args) => execFileSync("git", args, { cwd: directory, stdio: "ignore", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.test", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.test" } });
	git("init", "-q", "-b", "main");
	for (const version of versions) {
		writeFileSync(join(directory, "package.json"), JSON.stringify({ name: `@mailflare/plugin-${id}`, version, mailflare: { id, kind: "app" } }));
		writeFileSync(join(directory, "index.txt"), `release ${version}`);
		git("add", "-A");
		git("commit", "-q", "-m", `release ${version}`);
		git("tag", `v${version}`);
	}
}

test("the build fetches each pinned release into external/, keeps what matches, and drops what is no longer pinned", () => {
	const base = join(scratch, "remote");
	makeRepository(base, "app-demo", ["1.0.0", "1.1.0"]);
	const root = join(scratch, "install");
	mkdirSync(root);
	const pins = { "app-demo": { repo: "acme/app-demo", version: "1.0.0" } };
	assert.deepEqual(fetchPinnedPlugins({ root, pins, base }), { added: ["app-demo"], updated: [], removed: [] });
	assert.equal(readFileSync(join(root, "external", "app-demo", "index.txt"), "utf8"), "release 1.0.0");
	assert.equal(existsSync(join(root, "external", "app-demo", ".git")), false);
	assert.deepEqual(fetchPinnedPlugins({ root, pins, base }), { added: [], updated: [], removed: [] }, "already at the pinned version: nothing fetched");
	assert.deepEqual(fetchPinnedPlugins({ root, pins: { "app-demo": { repo: "acme/app-demo", version: "1.1.0" } }, base }), { added: [], updated: ["app-demo"], removed: [] }, "upgrade");
	assert.equal(readFileSync(join(root, "external", "app-demo", "index.txt"), "utf8"), "release 1.1.0");
	assert.deepEqual(fetchPinnedPlugins({ root, pins: pins, base }), { added: [], updated: ["app-demo"], removed: [] }, "downgrade is a fetch of the older tag");
	assert.equal(readFileSync(join(root, "external", "app-demo", "index.txt"), "utf8"), "release 1.0.0");
	assert.deepEqual(fetchPinnedPlugins({ root, pins: {}, base }), { added: [], updated: [], removed: ["app-demo"] });
	assert.equal(existsSync(join(root, "external", "app-demo")), false);
});

test("a tag that holds another plugin or another version is refused and leaves nothing behind", () => {
	const base = join(scratch, "remote2");
	makeRepository(base, "other", ["1.0.0"], "app-other");
	const root = join(scratch, "install2");
	mkdirSync(root);
	assert.throws(() => fetchPinnedPlugins({ root, pins: { "app-demo": { repo: "acme/other", version: "1.0.0" } }, base }), /is plugin "app-other", not "app-demo"/);
	assert.throws(() => fetchPinnedPlugins({ root, pins: { "app-other": { repo: "acme/other", version: "9.9.9" } }, base }));
	assert.equal(existsSync(join(root, "external", "app-demo")), false);
});
