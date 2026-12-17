import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = mkdtempSync(join(root, "tests", ".tmp-system-"));
after(() => rmSync(outDir, { recursive: true, force: true }));
await build({
	entryPoints: { versions: join(root, "src/lib/system/versions.ts"), checks: join(root, "src/lib/system/checks-utils.ts"), upstream: join(root, "src/lib/system/upstream.ts") },
	outdir: outDir,
	outExtension: { ".js": ".mjs" },
	bundle: true,
	platform: "node",
	format: "esm",
	target: "node22",
	logLevel: "silent",
	alias: { "@": join(root, "src") },
	plugins: [{ name: "stub-storage", setup: (b) => b.onResolve({ filter: /^@\/lib\/plugins\/storage$/ }, () => ({ path: "stub", namespace: "stub" })) }, { name: "stub-load", setup: (b) => b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export const createPluginStorage = () => ({});", loader: "js" })) }],
});
const load = (name) => import(pathToFileURL(join(outDir, `${name}.mjs`)).href);
const { checkCompatibility, updateStatus, isNewer } = await load("versions");
const { timed, worstStatus } = await load("checks");
const { fetchUpstream } = await load("upstream");

const email = { id: "app-email", name: "Email", version: "1.2.0", mailflare: ">=0.5.0", requires: [], uses: [] };
const resend = { id: "email-resend", name: "Resend", version: "1.0.0", mailflare: ">=0.1.0", requires: ["app-email"], requiresRanges: { "app-email": "^1.0.0" }, uses: ["app-contacts"], usesRanges: { "app-contacts": "^2.0.0" } };
const contacts = { id: "app-contacts", name: "Contacts", version: "1.0.0", mailflare: null, requires: [], uses: [] };
const all = [email, resend, contacts];

test("compatibility names the item and both versions", () => {
	assert.deepEqual(checkCompatibility(email, all, "0.5.8", () => true), { ok: true, problems: [] });
	assert.deepEqual(checkCompatibility(email, all, "0.4.0", () => true).problems, ["Needs Mailflare >=0.5.0; this is 0.4.0"]);
	const soft = checkCompatibility(resend, all, "0.5.8", () => true);
	assert.equal(soft.ok, false);
	assert.deepEqual(soft.problems, ["Works better with Contacts ^2.0.0; this is 1.0.0"]);
	const old = [{ ...email, version: "2.0.0" }, resend, contacts];
	assert.deepEqual(checkCompatibility(resend, old, "0.5.8", () => true).problems[0], "Needs Email ^1.0.0; this is 2.0.0");
	assert.deepEqual(checkCompatibility(resend, all, "0.5.8", (id) => id !== "app-email").problems[0], "Needs Email, which is not in this build");
	assert.equal(checkCompatibility(resend, all, "0.5.8", (id) => id === "app-email").problems.length, 0, "a soft dependency that is absent is no problem");
});

test("updates say what has to update first", () => {
	assert.equal(isNewer("1.10.0", "1.9.0"), true);
	assert.equal(isNewer("1.0.0", "1.0.0"), false);
	assert.deepEqual(updateStatus(email, undefined, all, "0.5.8", null), { available: null, after: [] });
	assert.deepEqual(updateStatus(email, { id: "app-email", version: "1.2.0", mailflare: ">=0.5.0", requires: {} }, all, "0.5.8", null), { available: null, after: [] });
	assert.deepEqual(updateStatus(email, { id: "app-email", version: "2.0.0", mailflare: "^0.6.0", requires: {} }, all, "0.5.8", "0.6.0"), { available: "2.0.0", after: ["Mailflare 0.6.0"] });
	assert.deepEqual(updateStatus(resend, { id: "email-resend", version: "1.1.0", mailflare: ">=0.1.0", requires: { "app-email": "^2.0.0" } }, all, "0.5.8", null), { available: "1.1.0", after: ["Email ^2.0.0"] });
});

test("a check that throws or hangs becomes a warning and never rejects", async () => {
	assert.deepEqual(await timed(() => ({ status: "ok", message: "fine" })), { status: "ok", message: "fine" });
	assert.match((await timed(() => { throw new Error("boom"); })).message, /boom/);
	const slow = await timed(() => new Promise(() => {}), 20);
	assert.equal(slow.status, "warning");
	assert.match(slow.message, /Timed out after 20 ms/);
});

test("the worst status wins", () => {
	assert.equal(worstStatus([]), "ok");
	assert.equal(worstStatus([{ status: "ok" }, { status: "warning" }]), "warning");
	assert.equal(worstStatus([{ status: "warning" }, { status: "missing" }, { status: "ok" }]), "missing");
});

test("upstream reading uses GitHub releases, not the branch, and sends nothing about the installation", async () => {
	const urls = [];
	const fetcher = async (url, init) => {
		urls.push([url, init]);
		if (url === "https://api.github.com/repos/coworkinc/mailflare/releases/latest") return Response.json({ tag_name: "v0.6.0" });
		if (url === "https://api.github.com/repos/acme/mailflare-fancy/releases/latest") return Response.json({ tag_name: "v2.1.0" });
		if (url === "https://api.github.com/repos/acme/mailflare-liar/releases/latest") return Response.json({ tag_name: "v3.0.0" });
		if (url === "https://raw.githubusercontent.com/coworkinc/mailflare/v0.6.0/packages/plugin-app-email/package.json") return Response.json({ version: "1.1.0", mailflare: { mailflare: "^0.6.0", requires: ["app-x"] } });
		if (url === "https://raw.githubusercontent.com/acme/mailflare-fancy/v2.1.0/package.json") return Response.json({ version: "2.1.0", mailflare: { mailflare: ">=0.5.0" } });
		if (url === "https://raw.githubusercontent.com/acme/mailflare-liar/v3.0.0/package.json") return Response.json({ version: "2.9.0", mailflare: {} });
		return new Response("nope", { status: 404 });
	};
	const snapshot = await fetchUpstream([
		{ id: "app-email", package: "plugin-app-email" },
		{ id: "gone", package: "plugin-gone" },
		{ id: "nopackage" },
		{ id: "fancy", repository: "acme/mailflare-fancy" },
		{ id: "liar", repository: "acme/mailflare-liar" },
		{ id: "unreleased", repository: "acme/no-releases" },
	], new Date("2026-12-10T00:00:00Z"), fetcher);
	assert.equal(snapshot.systemVersion, "0.6.0", "the system version is its latest release, not main's package.json");
	assert.deepEqual(snapshot.items, [
		{ id: "app-email", version: "1.1.0", mailflare: "^0.6.0", requires: { "app-x": "*" } },
		{ id: "fancy", version: "2.1.0", mailflare: ">=0.5.0", requires: {} },
	]);
	const list = "https://raw.githubusercontent.com/coworkinc/extensions/main/extensions.json";
	assert.ok(urls.every(([url]) => url === list || !url.includes("/main/")), "only the plugin list is read from a branch");
	assert.ok(urls.every(([url, init]) => /^https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//.test(url) && !init.body && !JSON.stringify(init.headers).includes("uthorization")));
});

test("with no release published, nothing is offered", async () => {
	const snapshot = await fetchUpstream([{ id: "app-email", package: "plugin-app-email" }], new Date("2026-12-10T00:00:00Z"), async () => new Response("not found", { status: 404 }));
	assert.equal(snapshot.systemVersion, null);
	assert.deepEqual(snapshot.items, []);
});
