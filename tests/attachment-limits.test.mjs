import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = mkdtempSync(join(tmpdir(), "mailflare-attachment-limits-"));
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

const {
	DEFAULT_OUTBOUND_ATTACHMENT_MAX_MB,
	outboundAttachmentCeilingMb,
	clampOutboundAttachmentMb,
	resolveOutboundAttachmentMb,
	outgoingSizeError,
	requestBodyLimit,
	planAttachmentDelivery,
	clampDirectAttachMb,
	maxMimeAttachmentRawBytes,
	DEFAULT_DIRECT_ATTACH_MB,
} = await bundle("src/lib/email/attachment-limits.ts", "limits.mjs");

const MB = 1_000_000;
const MIB = 1024 * 1024;

test("the default and ceiling are 100 MB on Workers and Node", () => {
	assert.equal(DEFAULT_OUTBOUND_ATTACHMENT_MAX_MB, 100);
	assert.equal(outboundAttachmentCeilingMb(false), 100);
	assert.equal(outboundAttachmentCeilingMb(true), 100);
});

test("outgoing size limit: each file and the total stay within the administrator's setting", () => {
	assert.equal(outgoingSizeError([100 * MB], 100), null);
	assert.match(outgoingSizeError([100 * MB + 1], 100), /100 MB/);
	assert.match(outgoingSizeError([60 * MB, 60 * MB], 100), /100 MB/);
	assert.equal(outgoingSizeError([40 * MB], 50), null);
	assert.match(outgoingSizeError([51 * MB], 50), /50 MB/);
	assert.equal(outgoingSizeError([], 100), null);
});

test("request bodies keep the 30 MiB form-data cap; larger files use multipart uploads", () => {
	assert.equal(requestBodyLimit(100), 30 * MIB);
	assert.equal(requestBodyLimit(25), 30 * MIB);
	assert.ok(requestBodyLimit(10) >= (10 * MB * 4) / 3, "room for a base64 JSON body of the largest allowed small file");
	assert.ok(requestBodyLimit(10) < 30 * MIB);
});

test("files stay attached while the encoded message fits the 20 MB default, on every provider", () => {
	assert.equal(DEFAULT_DIRECT_ATTACH_MB, 20);
	for (const provider of ["cloudflare", "resend", "ses"]) {
		assert.deepEqual(planAttachmentDelivery(provider, [3_100_000], 10_000), [false], "a 3.1 MB PDF is a real attachment");
		assert.deepEqual(planAttachmentDelivery(provider, [14 * MB], 10_000), [false], "14 MB encodes to about 18.7 MB");
		assert.deepEqual(planAttachmentDelivery(provider, [15 * MB], 10_000), [true], "15 MB encodes to 20 MB, over the budget");
		assert.deepEqual(planAttachmentDelivery(provider, [8 * MB, 8 * MB], 10_000), [false, true], "the second file would pass 20 MB together");
		assert.deepEqual(planAttachmentDelivery(provider, [30 * MB, 5 * MB], 10_000), [true, false]);
	}
});

test("an administrator can lower or raise the budget, but never past the provider's own limit", () => {
	assert.deepEqual(planAttachmentDelivery("resend", [3 * MB], 10_000, 5), [false]);
	assert.deepEqual(planAttachmentDelivery("resend", [4 * MB], 10_000, 5), [true]);
	assert.deepEqual(planAttachmentDelivery("cloudflare", [18 * MB], 10_000, 25), [false], "18 MB encodes to 24 MB, inside 25 MB");
	assert.deepEqual(planAttachmentDelivery("ses", [19 * MB], 10_000, 25), [true], "19 MB encodes past Gmail's 25 MB");
	assert.deepEqual(planAttachmentDelivery("resend", [18 * MB], 10_000, 99), [false], "a value above 25 is treated as 25");
	assert.deepEqual(planAttachmentDelivery("resend", [19 * MB], 10_000, 99), [true]);
});

test("the direct-attach setting is whole MB from 1 to 25 and falls back to 20", () => {
	assert.equal(clampDirectAttachMb(20), 20);
	assert.equal(clampDirectAttachMb(0), 1);
	assert.equal(clampDirectAttachMb(99), 25);
	assert.equal(clampDirectAttachMb(12.9), 12);
	assert.equal(clampDirectAttachMb(null), 20);
	assert.equal(clampDirectAttachMb(Number.NaN), 20);
	assert.ok(maxMimeAttachmentRawBytes(20) < 15 * MB && maxMimeAttachmentRawBytes(20) > 14 * MB, "about three quarters of 20 MB");
	assert.ok(maxMimeAttachmentRawBytes(25) > maxMimeAttachmentRawBytes(20));
});

test("small attachments stay attached on Resend and SES", () => {
	assert.deepEqual(planAttachmentDelivery("resend", [8 * MB, 3 * MB], 10_000), [false, false]);
});

test("stored values are clamped per runtime and the old 25 MB default becomes 100 MB", () => {
	assert.equal(clampOutboundAttachmentMb(50, false), 50);
	assert.equal(clampOutboundAttachmentMb(40, false), 40);
	assert.equal(clampOutboundAttachmentMb(40, true), 40);
	assert.equal(clampOutboundAttachmentMb(500, true), 100);
	assert.equal(clampOutboundAttachmentMb(10, false), 10);
	assert.equal(clampOutboundAttachmentMb(0, true), 1);
	assert.equal(clampOutboundAttachmentMb(Number.NaN, true), 100);
	assert.equal(clampOutboundAttachmentMb(undefined, false), 100);
	assert.equal(resolveOutboundAttachmentMb(25, false), 100, "the old stored default migrates to the new cap");
	assert.equal(resolveOutboundAttachmentMb(40, false), 40, "a deliberate custom value is kept");
	assert.equal(resolveOutboundAttachmentMb(500, true), 100);
});
