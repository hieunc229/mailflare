import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { importViolation, parseListFile, parsePinnedPlugins, pluginDownloads, validateListVersions, validateSdkRanges } from "../scripts/resolve-plugins-utils.mjs";
import { fetchPinnedPlugins, linkPlugins } from "../scripts/fetch-plugins-utils.mjs";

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

test("the config file names each plugin at one exact version; no owner means the main organization", () => {
	const { plugins, entries } = parseListFile(JSON.stringify({ plugins: { "app-x": "1.2.3", "acme/video-y": "2.0.0" } }), "org");
	assert.deepEqual(plugins, ["app-x", "video-y"]);
	assert.deepEqual(entries, [{ key: "app-x", id: "app-x", owner: null, repo: "org/plugin-app-x", version: "1.2.3" }, { key: "acme/video-y", id: "video-y", owner: "acme", repo: "acme/video-y", version: "2.0.0" }]);
	assert.deepEqual(parseListFile(JSON.stringify({ plugins: {} })).plugins, []);
	assert.deepEqual(parseListFile(JSON.stringify({ plugins: ["app-x"] })).entries, [{ key: "app-x", id: "app-x", owner: null, repo: null, version: null }], "the first shape, ids only, is still read");
	for (const bad of [{ "app-x": "^1.2.3" }, { "app-x": "latest" }, { "App X": "1.0.0" }, { "a/b/c": "1.0.0" }, { "app-x": 1 }, { "app-x": "1.0.0", "acme/app-x": "1.0.0" }]) assert.throws(() => parseListFile(JSON.stringify({ plugins: bad })), undefined, JSON.stringify(bad));
	for (const bad of [{ "app-x": { repo: "https://evil/x", version: "1.0.0" } }, { "app-x": { repo: "a/b" } }, []]) assert.throws(() => parsePinnedPlugins(bad));
});

test("your own checkout is not downloaded and must be listed at its version", () => {
	const local = new Map([["app-email", "1.0.0"]]);
	const { entries } = parseListFile(JSON.stringify({ plugins: { "app-email": "1.0.0", "app-x": "1.2.3", "acme/video-y": "2.0.0" } }), "org");
	assert.deepEqual(pluginDownloads(entries, local, {}, "org"), { "app-x": { repo: "org/plugin-app-x", version: "1.2.3" }, "video-y": { repo: "acme/video-y", version: "2.0.0" } });
	assert.throws(() => pluginDownloads(parseListFile('{"plugins":{"app-email":"1.1.0"}}').entries, local, {}), /asks for app-email 1\.1\.0, but your checkout in packages\/plugin-app-email is 1\.0\.0/);
	assert.throws(() => pluginDownloads(parseListFile('{"plugins":{"acme/app-email":"1.0.0"}}').entries, local, {}), /is your own checkout/);
	assert.deepEqual(pluginDownloads(parseListFile('{"plugins":["app-x"]}').entries, local, {}), {}, "no version and no default: nothing to download");
});

test("the starter set is downloaded whether listed or not (the list decides what is built); the conventional repository prefixes are not part of the id", () => {
	assert.deepEqual(pluginDownloads([], new Map(), { "app-x": "1.0.0" }, "org"), { "app-x": { repo: "org/plugin-app-x", version: "1.0.0" } });
	assert.deepEqual(pluginDownloads(parseListFile('{"plugins":["app-x"]}').entries, new Map(), { "app-x": "1.0.0" }, "org"), { "app-x": { repo: "org/plugin-app-x", version: "1.0.0" } });
	assert.deepEqual(pluginDownloads(parseListFile('{"plugins":{"app-x":"2.0.0"}}', "org").entries, new Map(), { "app-x": "1.0.0", "app-y": "1.0.0" }, "org"), { "app-x": { repo: "org/plugin-app-x", version: "2.0.0" }, "app-y": { repo: "org/plugin-app-y", version: "1.0.0" } }, "a starter plugin the list leaves out is still downloaded");
	assert.deepEqual(pluginDownloads([], new Map(), { "app-x": "1.0.0", "app-y": "1.0.0" }, "org", ["app-y"]), { "app-x": { repo: "org/plugin-app-x", version: "1.0.0" }, "app-y": { repo: "org/plugin-app-y", version: "1.0.0" } }, "no list: the starter set");
	assert.deepEqual(pluginDownloads(parseListFile('{"plugins":{"app-x":"2.0.0"}}', "org").entries, new Map(), { "app-x": "1.0.0", "db-d1": "1.0.0" }, "org", ["db-d1"]), { "app-x": { repo: "org/plugin-app-x", version: "2.0.0" }, "db-d1": { repo: "org/plugin-db-d1", version: "1.0.0" } }, "what the environment needs is added");
	assert.equal(parseListFile('{"plugins":{"acme/coworkinc-video-y":"1.0.0"}}').entries[0].id, "video-y");
});

test("a listed version needs the package at exactly that version; an SDK range must fit", () => {
	const catalog = [{ id: "app-x", version: "1.2.3", sdk: "^1.0.0" }];
	validateListVersions(catalog, parseListFile('{"plugins":{"app-x":"1.2.3"}}').entries);
	assert.throws(() => validateListVersions(catalog, parseListFile('{"plugins":{"app-x":"1.2.4"}}').entries), /asks for app-x 1\.2\.4, but this build has app-x 1\.2\.3/);
	assert.throws(() => validateListVersions(catalog, parseListFile('{"plugins":{"app-y":"1.0.0"}}').entries), /was not downloaded/);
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

test("the build fetches each pinned release into packages/, keeps what matches, and never deletes a folder", () => {
	const base = join(scratch, "remote");
	makeRepository(base, "app-demo", ["1.0.0", "1.1.0"]);
	const root = join(scratch, "install");
	mkdirSync(root);
	const pins = { "app-demo": { repo: "acme/app-demo", version: "1.0.0" } };
	assert.deepEqual(fetchPinnedPlugins({ root, pins, base }), { added: ["app-demo"], updated: [] });
	assert.equal(readFileSync(join(root, "packages", "plugin-app-demo", "index.txt"), "utf8"), "release 1.0.0");
	assert.equal(existsSync(join(root, "packages", "plugin-app-demo", ".git")), false);
	assert.deepEqual(fetchPinnedPlugins({ root, pins, base }), { added: [], updated: [] }, "already at the pinned version: nothing fetched");
	assert.deepEqual(fetchPinnedPlugins({ root, pins: { "app-demo": { repo: "acme/app-demo", version: "1.1.0" } }, base }), { added: [], updated: ["app-demo"] }, "upgrade");
	assert.equal(readFileSync(join(root, "packages", "plugin-app-demo", "index.txt"), "utf8"), "release 1.1.0");
	assert.deepEqual(fetchPinnedPlugins({ root, pins: pins, base }), { added: [], updated: ["app-demo"] }, "downgrade is a fetch of the older tag");
	assert.equal(readFileSync(join(root, "packages", "plugin-app-demo", "index.txt"), "utf8"), "release 1.0.0");
	const folder = join(root, "packages", "plugin-app-demo");
	assert.deepEqual(fetchPinnedPlugins({ root, pins: {}, base }), { added: [], updated: [] });
	assert.equal(existsSync(folder), true, "no longer pinned: left in place");
	const manifest = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
	writeFileSync(join(folder, "package.json"), JSON.stringify({ ...manifest, mailflare: { ...manifest.mailflare, repository: "other/app-demo" } }));
	assert.deepEqual(fetchPinnedPlugins({ root, pins, base }), { added: [], updated: ["app-demo"] }, "same version from another repository");
	mkdirSync(join(folder, ".git"));
	assert.deepEqual(fetchPinnedPlugins({ root, pins: { "app-demo": { repo: "acme/app-demo", version: "1.1.0" } }, base }), { added: [], updated: [] }, "your own checkout is never touched");
	assert.equal(readFileSync(join(folder, "index.txt"), "utf8"), "release 1.0.0");
});

test("a tag that holds another plugin or another version is refused and leaves nothing behind", () => {
	const base = join(scratch, "remote2");
	makeRepository(base, "other", ["1.0.0"], "app-other");
	const root = join(scratch, "install2");
	mkdirSync(root);
	assert.throws(() => fetchPinnedPlugins({ root, pins: { "app-demo": { repo: "acme/other", version: "1.0.0" } }, base }), /is plugin "app-other", not "app-demo"/);
	assert.throws(() => fetchPinnedPlugins({ root, pins: { "app-other": { repo: "acme/other", version: "9.9.9" } }, base }));
	assert.equal(existsSync(join(root, "packages", "plugin-app-demo")), false);
});

test("downloaded plugins are linked into node_modules, as npm ci ran before they arrived", () => {
	const root = join(scratch, "linked");
	mkdirSync(join(root, "packages", "plugin-app-demo"), { recursive: true });
	writeFileSync(join(root, "packages", "plugin-app-demo", "package.json"), '{"name":"@mailflare/plugin-app-demo"}');
	linkPlugins(root);
	linkPlugins(root);
	assert.equal(existsSync(join(root, "node_modules", "@mailflare", "plugin-app-demo", "package.json")), true);
});
