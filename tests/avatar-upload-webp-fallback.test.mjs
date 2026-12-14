import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { JSDOM } from "jsdom";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const directory = mkdtempSync(join(root, "node_modules", "avatar-upload-webp-test-"));
after(() => rmSync(directory, { recursive: true, force: true }));

await build({
	stdin: {
		contents: `export { appendOptimizedAvatar } from "./src/lib/avatar-upload-client.ts";
export { getOptimizedAvatarFiles, storeAvatarImages } from "./src/lib/avatar-images.ts";`,
		resolveDir: root,
		sourcefile: "avatar-upload-webp-entry.ts",
	},
	outfile: join(directory, "entry.mjs"),
	bundle: true,
	platform: "node",
	format: "esm",
	target: "node22",
	packages: "external",
	logLevel: "silent",
});
const { appendOptimizedAvatar, getOptimizedAvatarFiles, storeAvatarImages } = await import(
	pathToFileURL(join(directory, "entry.mjs")).href
);

const dom = new JSDOM("<!doctype html>", { url: "http://localhost/" });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLCanvasElement = dom.window.HTMLCanvasElement;
HTMLCanvasElement.prototype.getContext = function getContext() {
	return {
		imageSmoothingEnabled: true,
		imageSmoothingQuality: "high",
		drawImage() {},
	};
};
globalThis.createImageBitmap = async () => ({
	width: 64,
	height: 64,
	close() {},
});
after(() => {
	dom.window.close();
	delete globalThis.window;
	delete globalThis.document;
	delete globalThis.HTMLCanvasElement;
	delete globalThis.createImageBitmap;
});

function stubToBlob(factory) {
	HTMLCanvasElement.prototype.toBlob = function toBlob(callback, type) {
		callback(factory(type));
	};
}

function blobOf(type, bytes = 8) {
	return new Blob([new Uint8Array(bytes).fill(1)], { type });
}

function sourceFile(type = "image/png") {
	return new File([new Uint8Array(32).fill(7)], "photo", { type });
}

async function optimize(sourceType) {
	const form = new FormData();
	await appendOptimizedAvatar(form, sourceFile(sourceType));
	return { file: form.get("file"), preview: form.get("preview") };
}

test("WebKit canvas toBlob PNG fallback is uploaded instead of rejected", async () => {
	stubToBlob((type) => blobOf(type === "image/webp" ? "image/png" : type || "image/png"));
	const { file, preview } = await optimize();
	assert.equal(file?.type, "image/png");
	assert.equal(file?.name, "avatar.png");
	assert.ok(file?.size > 0);
	assert.equal(preview?.type, "image/png");
	assert.equal(preview?.name, "avatar-preview.png");
	assert.ok(preview?.size > 0);
});

test("Chromium WebP toBlob still uploads avatar.webp", async () => {
	stubToBlob((type) => blobOf(type || "image/png"));
	const { file, preview } = await optimize();
	assert.equal(file?.type, "image/webp");
	assert.equal(file?.name, "avatar.webp");
	assert.equal(preview?.type, "image/webp");
	assert.equal(preview?.name, "avatar-preview.webp");
});

const webkit = (pngBytes) => (type) =>
	type === "image/jpeg" ? blobOf("image/jpeg") : blobOf("image/png", pngBytes);

test("WebKit sends JPEG photos as JPEG", async () => {
	stubToBlob(webkit(8));
	const { file, preview } = await optimize("image/jpeg");
	assert.equal(file?.type, "image/jpeg");
	assert.equal(preview?.type, "image/jpeg");
});

test("WebKit PNG over the server limit is re-encoded as JPEG", async () => {
	stubToBlob(webkit(1024 * 1024 + 1));
	const { file } = await optimize();
	assert.equal(file?.type, "image/jpeg");
	assert.equal(file?.name, "avatar.jpeg");
});

test("canvas toBlob JPEG fallback is uploaded as avatar.jpeg", async () => {
	stubToBlob(() => blobOf("image/jpeg"));
	const { file, preview } = await optimize();
	assert.equal(file?.type, "image/jpeg");
	assert.equal(file?.name, "avatar.jpeg");
	assert.equal(preview?.type, "image/jpeg");
	assert.equal(preview?.name, "avatar-preview.jpeg");
});

test("empty or unknown canvas blobs still fail with Unable to process this image", async () => {
	for (const factory of [
		() => null,
		() => blobOf(""),
		() => blobOf("application/octet-stream"),
		() => blobOf("image/gif"),
		() => blobOf("image/png", 0),
	]) {
		stubToBlob(factory);
		await assert.rejects(optimize(), { message: "Unable to process this image" });
	}
});

function avatarPair(type, { fullSize = 16, previewSize = 4 } = {}) {
	const ext = type === "image/jpeg" ? "jpeg" : type === "image/png" ? "png" : "webp";
	const form = new FormData();
	form.set("file", new File([new Uint8Array(fullSize).fill(2)], `avatar.${ext}`, { type }));
	form.set("preview", new File([new Uint8Array(previewSize).fill(3)], `avatar-preview.${ext}`, { type }));
	return form;
}

test("getOptimizedAvatarFiles accepts WebP, PNG, and JPEG pairs", () => {
	for (const type of ["image/webp", "image/png", "image/jpeg"]) {
		const files = getOptimizedAvatarFiles(avatarPair(type));
		assert.ok(files, `expected ${type} pair to be accepted`);
		assert.equal(files.full.type, type);
		assert.equal(files.preview.type, type);
	}
});

test("getOptimizedAvatarFiles still rejects missing files, unknown types, and oversized payloads", () => {
	assert.equal(getOptimizedAvatarFiles(new FormData()), null);

	const gif = avatarPair("image/gif");
	assert.equal(getOptimizedAvatarFiles(gif), null);

	const empty = avatarPair("image/png", { fullSize: 0 });
	assert.equal(getOptimizedAvatarFiles(empty), null);

	const tooBig = avatarPair("image/png", { fullSize: 1024 * 1024 + 1 });
	assert.equal(getOptimizedAvatarFiles(tooBig), null);

	const previewTooBig = avatarPair("image/jpeg", { previewSize: 32 * 1024 + 1 });
	assert.equal(getOptimizedAvatarFiles(previewTooBig), null);
});

test("storeAvatarImages writes the File content type instead of hardcoding image/webp", async () => {
	const puts = [];
	const bucket = {
		async put(key, _value, options) {
			puts.push({ key, contentType: options?.httpMetadata?.contentType });
		},
	};
	await storeAvatarImages(
		bucket,
		"avatars/u1",
		new File([new Uint8Array(8)], "avatar.png", { type: "image/png" }),
		new File([new Uint8Array(4)], "avatar-preview.png", { type: "image/png" }),
	);
	assert.deepEqual(
		puts.sort((a, b) => a.key.localeCompare(b.key)),
		[
			{ key: "avatars/u1", contentType: "image/png" },
			{ key: "avatars/u1:preview", contentType: "image/png" },
		],
	);
});
