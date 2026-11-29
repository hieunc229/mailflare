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

test("Cloudflare attaches files up to the 25 MiB encoded message budget and links the overflow", () => {
	assert.deepEqual(planAttachmentDelivery("cloudflare", [3_100_000], 10_000), [false], "a 3.1 MB PDF is now a real attachment");
	assert.deepEqual(planAttachmentDelivery("cloudflare", [18 * MB], 10_000), [false]);
	assert.deepEqual(planAttachmentDelivery("cloudflare", [20 * MB], 10_000), [true], "encoding takes it past 25 MiB");
	assert.deepEqual(planAttachmentDelivery("cloudflare", [15 * MB, 15 * MB], 10_000), [false, true], "the second file would push the encoded message past 25 MiB");
});

test("Resend and SES stay inside Gmail's 25 MB encoded limit, tighter than Resend's 40 MB", () => {
	for (const provider of ["resend", "ses"]) {
		assert.deepEqual(planAttachmentDelivery(provider, [18 * MB], 10_000), [false]);
		assert.deepEqual(planAttachmentDelivery(provider, [18_600_000], 10_000), [true], "encoded size passes the Gmail budget");
		assert.deepEqual(planAttachmentDelivery(provider, [15 * MB, 5 * MB], 10_000), [false, true]);
		assert.deepEqual(planAttachmentDelivery(provider, [30 * MB, 5 * MB], 10_000), [true, false]);
	}
});

test("small attachments stay attached on Resend and SES", () => {
	assert.deepEqual(planAttachmentDelivery("resend", [8 * MB, 10 * MB], 10_000), [false, false]);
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
