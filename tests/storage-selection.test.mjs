import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = mkdtempSync(join(tmpdir(), "mailflare-storage-"));
after(() => rmSync(outDir, { recursive: true, force: true }));

// A build with the R2 connector and one storage plugin, "example", that is set up by EXAMPLE_BUCKET.
const stub = join(outDir, "platform-stub.mjs");
writeFileSync(stub, `
export const platformConnectors = [
	{ type: "storage", id: "r2", name: "R2", open: (env) => env.BUCKET ?? null },
	{ type: "storage", id: "example", name: "Example", configured: (env) => !!env.EXAMPLE_BUCKET, problem: () => null, open: (env) => (env.EXAMPLE_BUCKET ? { from: "example" } : null) },
];
`);
const stubPlugin = { name: "platform-stub", setup: (b) => b.onResolve({ filter: /^@\/plugins\/generated-platform$/ }, () => ({ path: stub })) };

async function bundle(entry, outfile) {
	await build({ entryPoints: [join(root, entry)], outfile: join(outDir, outfile), bundle: true, platform: "node", format: "esm", target: "node22", logLevel: "silent", alias: { "@": join(root, "src") }, plugins: [stubPlugin] });
	return import(pathToFileURL(join(outDir, outfile)).href);
}

const { withStorage } = await bundle("src/lib/storage/index.ts", "index.mjs");
const { activeStorage } = await bundle("src/lib/storage/active.ts", "active.mjs");
const { selectStorage, requestedStorage } = await bundle("src/lib/storage/selection.ts", "selection.mjs");
const { storageRequired } = await import(pathToFileURL(join(root, "scripts", "resolve-plugins-utils.mjs")).href);

const S3 = { S3_BUCKET: "b", S3_REGION: "us-east-1", S3_ACCESS_KEY_ID: "a", S3_SECRET_ACCESS_KEY: "s" };
const B2 = { B2_KEY_ID: "k", B2_APPLICATION_KEY: "s", B2_BUCKET: "b", B2_ENDPOINT: "s3.us-west-004.backblazeb2.com" };
const base = { BUCKET: "r2-binding", DB: "d1" };

test("MAILFLARE_STORAGE names a plugin: that plugin serves BUCKET", () => {
	const env = withStorage({ ...base, MAILFLARE_STORAGE: "example", EXAMPLE_BUCKET: "x" });
	assert.deepEqual(env.BUCKET, { from: "example" });
	assert.equal(env.DB, "d1");
});

test("MAILFLARE_STORAGE=r2 keeps R2 even while a plugin's variables are set", () => {
	const env = { ...base, MAILFLARE_STORAGE: "r2", EXAMPLE_BUCKET: "x" };
	assert.equal(activeStorage(env).provider, "r2");
	assert.equal(withStorage(env).BUCKET, "r2-binding");
});

test("a named plugin beats S3_* and B2_*", () => {
	const env = withStorage({ ...base, ...S3, ...B2, MAILFLARE_STORAGE: "example", EXAMPLE_BUCKET: "x" });
	assert.deepEqual(env.BUCKET, { from: "example" });
});

test("a named s3 or backblaze beats the others, and needs its own variables", () => {
	assert.equal(activeStorage({ ...base, ...S3, ...B2, MAILFLARE_STORAGE: "s3" }).provider, "s3");
	assert.equal(activeStorage({ ...base, ...S3, ...B2, MAILFLARE_STORAGE: "b2" }).provider, "backblaze");
	assert.equal(activeStorage({ ...base, ...S3, ...B2, MAILFLARE_STORAGE: " Backblaze " }).provider, "backblaze");
	assert.throws(() => withStorage({ ...base, ...B2, MAILFLARE_STORAGE: "s3" }), /MAILFLARE_STORAGE=s3, but AWS S3 is not set up/);
	assert.throws(() => withStorage({ ...base, ...S3, MAILFLARE_STORAGE: "backblaze" }), /MAILFLARE_STORAGE=backblaze, but Backblaze B2 is not set up/);
});

test("a name that is not in the build stops with an error that names it, and never falls back", () => {
	for (const extra of [{}, S3, B2, { EXAMPLE_BUCKET: "x" }]) {
		assert.throws(() => withStorage({ ...base, ...extra, MAILFLARE_STORAGE: "ghost" }), /MAILFLARE_STORAGE=ghost, but there is no storage "ghost" in this build/);
	}
});

test("a built-in name the runtime does not have stops with an error", () => {
	assert.throws(() => withStorage({ ...base, MAILFLARE_STORAGE: "files" }), /files is only available on the self-hosted Node server/);
	assert.throws(() => withStorage({ ...base, MAILFLARE_STORAGE: "vercel-blob" }), /only available on Vercel/);
	assert.throws(() => withStorage({ ...base, MAILFLARE_RUNTIME: "node", MAILFLARE_STORAGE: "r2" }), /only available on Cloudflare Workers/);
	assert.equal(activeStorage({ ...base, MAILFLARE_RUNTIME: "node", MAILFLARE_STORAGE: "files", ...S3 }).provider, "files");
	assert.equal(activeStorage({ ...base, MAILFLARE_RUNTIME: "vercel", MAILFLARE_STORAGE: "vercel-blob", ...S3 }).provider, "vercel-blob");
});

test("a named plugin that is not set up stops with an error", () => {
	assert.throws(() => withStorage({ ...base, MAILFLARE_STORAGE: "example" }), /storage plugin "example" is selected but not set up/);
});

test("nothing named: B2, then S3, then a plugin with its variables, then the platform's own", () => {
	assert.equal(withStorage(base).BUCKET, "r2-binding");
	assert.equal(activeStorage(base).provider, "r2");
	assert.equal(activeStorage({ ...base, MAILFLARE_RUNTIME: "node" }).provider, "files");
	assert.equal(activeStorage({ ...base, MAILFLARE_RUNTIME: "vercel" }).provider, "vercel-blob");
	assert.equal(activeStorage({ ...base, EXAMPLE_BUCKET: "x" }).provider, "example");
	assert.equal(activeStorage({ ...base, EXAMPLE_BUCKET: "x", ...S3 }).provider, "s3");
	assert.equal(activeStorage({ ...base, EXAMPLE_BUCKET: "x", ...S3, ...B2 }).provider, "backblaze");
	assert.equal(requestedStorage({ MAILFLARE_STORAGE: "  " }), null);
});

test("selectStorage skips the R2 connector when looking for plugins", () => {
	assert.equal(selectStorage({}, [{ id: "r2", configured: () => true }]).provider, "r2");
});

test("the build asks for storage-r2 only when R2 is what will be used", () => {
	assert.equal(storageRequired({}), "storage-r2");
	assert.equal(storageRequired({ MAILFLARE_STORAGE: "r2", B2_BUCKET: "x" }), "storage-r2");
	assert.equal(storageRequired({ MAILFLARE_STORAGE: "example" }), null);
	assert.equal(storageRequired({ MAILFLARE_STORAGE: "backblaze" }), null);
	assert.equal(storageRequired({ B2_BUCKET: "x" }), null);
});
