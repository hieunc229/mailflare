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

test("the card uses the Mailflare design tokens as inline hex, not per-type colours or a near-black button", () => {
	const { html } = sharedFileNotice(files, 30);
	// Primary button fill (primary), neutral borders (line), accent badge (accent-tint, accent-selected, accent-strong).
	assert.match(html, /background:#2563eb;color:#ffffff/);
	assert.match(html, /border:1px solid #e5e5e5/);
	assert.match(html, /bgcolor="#eff6ff"/);
	assert.match(html, /color:#1d4ed8/);
	assert.match(html, /border-radius:12px/);
	assert.match(html, /border-radius:16px/);
	assert.match(html, /Geist,/);
	assert.doesNotMatch(html, /#111827|#f3f4f6|#e5e7eb|#dc2626|#7c3aed|#15803d|#ea580c|#0891b2/i);
	assert.match(html, /aria-label="Download file: Q3 &lt;report&gt;\.pdf \(31\.4 MB\)"/);
});

test("every file type gets the same neutral badge colour", () => {
	const { html } = sharedFileNotice([
		{ filename: "a.pdf", size: 1_000_000, url: "https://x.test/1" },
		{ filename: "b.zip", size: 1_000_000, url: "https://x.test/2" },
		{ filename: "c.xlsx", size: 1_000_000, url: "https://x.test/3" },
	], 30);
	assert.equal((html.match(/bgcolor="#eff6ff"/g) ?? []).length, 3);
	assert.equal((html.match(/color:#1d4ed8/g) ?? []).length, 3);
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

test("the sentence and expiry line appear only when enabled, with the administrator's text and days", () => {
	const off = sharedFileNotice(files, 14);
	assert.equal(off.intro, "");
	assert.doesNotMatch(off.html, /Expires in/);
	const on = sharedFileNotice(files, 14, undefined, { enabled: true, text: "Shared with you <b>(expires in {days} days)</b>" });
	assert.equal(on.intro, "Shared with you <b>(expires in 14 days)</b>");
	assert.match(on.htmlBlock, /Shared with you &lt;b&gt;\(expires in 14 days\)&lt;\/b&gt;/);
	assert.match(on.html, /Expires in 14 days/);
	assert.match(on.textBlock("Hi"), /^Hi\n\nShared with you/);
	assert.match(sharedFileNotice(files, 30, undefined, { enabled: true }).intro, /^Files shared through Mailflare/);
});

test("the links style keeps a plain list and clamps the lifetime", () => {
	const links = sharedFileNotice(files, 9999, undefined, { style: "links" });
	assert.match(links.htmlBlock, /<ul><li>Q3 &lt;report&gt;\.pdf/);
	assert.doesNotMatch(links.htmlBlock, /role="presentation"/);
	assert.match(sharedFileNotice(files, 9999, undefined, { enabled: true }).html, /Expires in 365 days/);
});
