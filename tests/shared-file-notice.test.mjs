import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = mkdtempSync(join(tmpdir(), "mailflare-shared-notice-"));
after(() => rmSync(outDir, { recursive: true, force: true }));

async function bundle(entry, outfile) {
	await build({
		entryPoints: [join(root, entry)],
		outfile: join(outDir, outfile),
		bundle: true,
		platform: "node",
		format: "esm",
		target: "node22",
		logLevel: "silent",
		alias: { "@": join(root, "src") },
	});
	return import(pathToFileURL(join(outDir, outfile)).href);
}

const { sharedFileNotice } = await bundle("src/lib/email/shared-file-notice.ts", "notice.mjs");
const { createTranslator } = await bundle("src/lib/i18n/utils.ts", "i18n.mjs");
const files = [{ filename: "Q3 <report>.pdf", size: 31_400_000, url: "https://mail.example.com/api/shared-files/share_1?a=1&b=2" }];

test("the shared-files notice is a download card, not a Mailflare-branded list", () => {
	const notice = sharedFileNotice(files, 30);
	assert.equal(notice.text, "Q3 <report>.pdf (31.4 MB): https://mail.example.com/api/shared-files/share_1?a=1&b=2");
	assert.doesNotMatch(notice.text, /Mailflare|Files shared through|expire/);
	assert.match(notice.html, /^<a href="https:\/\/mail\.example\.com\/api\/shared-files\/share_1\?a=1&amp;b=2"/);
	assert.match(notice.html, /role="presentation"/);
	assert.match(notice.html, />PDF</);
	assert.match(notice.html, /Q3 &lt;report&gt;\.pdf/);
	assert.match(notice.html, /31\.4 MB/);
	assert.match(notice.html, />Download file</);
	assert.equal((notice.html.match(/<a /g) ?? []).length, files.length, "one anchor per file");
	assert.doesNotMatch(notice.html, /Mailflare|<ul|<li|<script|<style/i);
});

test("the shared-files notice follows the sender's language", () => {
	const de = JSON.parse(readFileSync(join(root, "public/locales/de.json"), "utf8"));
	const notice = sharedFileNotice(files, 30, createTranslator("de", de));
	assert.ok(notice.html.includes(`>${de["attachment.sharedDownload"]}</span>`));
	assert.doesNotMatch(notice.text, /Mailflare|geteilte Dateien/);
});

test("two files get two separately escaping cards", () => {
	const notice = sharedFileNotice([
		{ filename: "a&b.xlsx", size: 1_000_000, url: "https://x.test/one?a=1&b=2" },
		{ filename: "notes.txt", size: 2_000, url: "https://x.test/two" },
	], 30);
	assert.equal((notice.html.match(/<a /g) ?? []).length, 2);
	assert.match(notice.html, /a&amp;b\.xlsx/);
	assert.match(notice.html, />XLSX</);
	assert.match(notice.html, />TXT</);
	assert.match(notice.html, /href="https:\/\/x\.test\/one\?a=1&amp;b=2"/);
});
