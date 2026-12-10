import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { loadApp, sharedMailboxSeed } from "./helpers/real-db.mjs";

const { app, newDatabase } = await loadApp("jmap-draft-body", `
	export { FileBucket } from "./server/runtime/file-bucket.ts";
	export { storeUpload } from "./packages/plugin-app-email/src/jmap/blobs.ts";
	export { processRequest } from "./packages/plugin-app-email/src/jmap/processor.ts";
`);

async function fixture(t) {
	const { env, db, sqlite } = await newDatabase(t, sharedMailboxSeed("read_only"));
	const bucketDir = mkdtempSync(join(tmpdir(), "mailflare-draft-body-"));
	t.after(() => rmSync(bucketDir, { recursive: true, force: true }));
	env.BUCKET = new app.FileBucket(bucketDir);
	const ctx = {
		env, db, accountId: "delegate", origin: "http://localhost", createdIds: {},
		auth: {
			userId: "delegate", user: { id: "delegate", email: "delegate@example.com", role: "user" },
			scopes: ["jmap"], mailboxIds: null,
		},
	};
	return { ctx, sqlite };
}

async function createDraft(ctx, body) {
	const response = await app.processRequest(ctx, {
		using: ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"],
		methodCalls: [["Email/set", {
			accountId: ctx.accountId,
			create: {
				draft: {
					mailboxIds: { "mb-delegate~drafts": true },
					from: [{ email: "delegate@example.com" }],
					to: [{ email: "recipient@example.net" }],
					...body,
				},
			},
		}, "draft"]],
	});
	const [[method, result]] = response.methodResponses;
	assert.equal(method, "Email/set", JSON.stringify(result));
	return result;
}

function storedBody(sqlite, result) {
	assert.deepEqual(result.notCreated, {});
	return { ...sqlite.prepare("SELECT text_body, html_body FROM messages WHERE id = ?").get(result.created.draft.id) };
}

test("Email/set stores a plain draft supplied as bodyStructure and bodyValues", async (t) => {
	const { ctx, sqlite } = await fixture(t);
	const result = await createDraft(ctx, {
		bodyStructure: { type: "text/plain", partId: "text" },
		bodyValues: { text: { value: "Message body" } },
	});
	assert.deepEqual(storedBody(sqlite, result), { text_body: "Message body", html_body: null });
});

test("Email/set keeps nested plain and HTML alternatives with uploaded attachments", async (t) => {
	const { ctx, sqlite } = await fixture(t);
	const inline = await app.storeUpload(ctx, new Uint8Array([1, 2]).buffer, "image/png", "logo.png");
	const file = await app.storeUpload(ctx, new TextEncoder().encode("Notes content").buffer, "text/plain", "notes.txt");
	const result = await createDraft(ctx, {
		bodyStructure: {
			type: "multipart/mixed",
			subParts: [
				{
					type: "multipart/related",
					subParts: [
						{
							type: "multipart/alternative",
							subParts: [
								{ type: "text/plain", partId: "text" },
								{ type: "text/html", partId: "html" },
							],
						},
						{ type: "image/png", blobId: inline.blobId, cid: "logo" },
					],
				},
				{ type: "text/plain", blobId: file.blobId, disposition: "attachment" },
			],
		},
		bodyValues: { text: { value: "Plain version" }, html: { value: '<p>HTML version</p><img src="cid:logo">' } },
	});
	assert.deepEqual(storedBody(sqlite, result), {
		text_body: "Plain version",
		html_body: '<p>HTML version</p><img src="cid:logo">',
	});
	const attachments = sqlite.prepare(
		"SELECT filename, content_type, disposition, content_id, r2_key FROM message_attachments WHERE message_id = ? ORDER BY filename",
	).all(result.created.draft.id);
	assert.deepEqual(attachments.map(({ filename, content_type, disposition, content_id }) =>
		[filename, content_type, disposition, content_id]), [
		["logo.png", "image/png", "inline", "logo"],
		["notes.txt", "text/plain", "attachment", null],
	]);
	const storedFile = await ctx.env.BUCKET.get(attachments[1].r2_key);
	assert.equal(await storedFile.text(), "Notes content");
});

test("Email/set does not create a partial draft if a structured attachment is missing", async (t) => {
	const { ctx, sqlite } = await fixture(t);
	const blobId = "up~upl_missing";
	const result = await createDraft(ctx, {
		bodyStructure: {
			type: "multipart/mixed",
			subParts: [
				{ type: "text/plain", partId: "text" },
				{ type: "image/png", blobId, disposition: "attachment" },
			],
		},
		bodyValues: { text: { value: "Message body" } },
	});
	assert.deepEqual(result.notCreated.draft, { type: "blobNotFound", notFound: [blobId] });
	assert.equal(sqlite.prepare("SELECT count(*) AS total FROM messages").get().total, 0);
});

test("Email/set rejects an oversized upload before reading or saving it", async (t) => {
	const { ctx, sqlite } = await fixture(t);
	ctx.env.BUCKET.get = async () => ({
		size: 101_000_000,
		arrayBuffer() { assert.fail("The oversized upload should not be read"); },
	});
	const result = await createDraft(ctx, {
		bodyStructure: {
			type: "multipart/mixed",
			subParts: [
				{ type: "text/plain", partId: "text" },
				{ type: "image/png", blobId: "up~upl_large", disposition: "attachment" },
			],
		},
		bodyValues: { text: { value: "Message body" } },
	});
	assert.equal(result.notCreated.draft.type, "tooLarge");
	assert.equal(sqlite.prepare("SELECT count(*) AS total FROM messages").get().total, 0);
});

test("Email/set rejects layouts whose body order it cannot preserve", async (t) => {
	const { ctx, sqlite } = await fixture(t);
	const plain = { type: "text/plain", partId: "text" };
	const html = { type: "text/html", partId: "html" };
	for (const bodyStructure of [
		{ type: "multipart/mixed", subParts: [plain, html] },
		{ type: "multipart/alternative", subParts: [html, plain] },
	]) {
		const result = await createDraft(ctx, {
			bodyStructure,
			bodyValues: { text: { value: "Plain version" }, html: { value: "<p>HTML version</p>" } },
		});
		assert.equal(result.notCreated.draft?.type, "invalidProperties", bodyStructure.type);
		assert.equal(sqlite.prepare("SELECT count(*) AS total FROM messages").get().total, 0);
	}
});

test("Email/set keeps accepting the existing flat body representation", async (t) => {
	const { ctx, sqlite } = await fixture(t);
	const result = await createDraft(ctx, {
		textBody: [{ type: "text/plain", partId: "text" }],
		htmlBody: [{ type: "text/html", partId: "html" }],
		bodyValues: { text: { value: "Plain version" }, html: { value: "<p>HTML version</p>" } },
	});
	assert.deepEqual(storedBody(sqlite, result), { text_body: "Plain version", html_body: "<p>HTML version</p>" });
});
