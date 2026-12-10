import { NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { agentDraftMetadata, messageAttachments, messages } from "@mailflare/plugin-sdk/host/db/schema";
import { requireUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { MAX_ATTACHMENT_COUNT, listMessageAttachments } from "@mailflare/plugin-sdk/host/lib/email/attachments";
import { outgoingSizeError } from "@mailflare/plugin-sdk/host/lib/email/attachment-limits";
import { getOutboundAttachmentMaxMb } from "@mailflare/plugin-sdk/host/lib/email/attachment-policy";
import { deleteAttachmentUpload, loadAttachmentUpload, saveAttachmentUpload, uploadedAttachment } from "@mailflare/plugin-sdk/host/lib/email/attachment-uploads";
import { resolveUploadedRequest } from "@mailflare/plugin-sdk/host/lib/uploads/direct";
import { userOwnsDraft } from "../../../../utils";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

type AttachmentUploadParams = { params: Promise<{ id: string; uploadId: string }> };

async function loadContext(request: Request, params: AttachmentUploadParams["params"]) {
	const { id, uploadId } = await params;
	const env = getEnv();
	const user = await requireUser(env, request);
	const db = getDb(env);
	const [draft] = await db.select().from(messages).where(eq(messages.id, id)).limit(1);
	if (!userOwnsDraft(draft, user.id)) return { error: NextResponse.json({ error: "Draft not found" }, { status: 404 }) } as const;
	const manifest = await loadAttachmentUpload(env, user.id, uploadId);
	if (!manifest || manifest.draftId !== id) return { error: NextResponse.json({ error: "Upload not found" }, { status: 404 }) } as const;
	return { env, db, user, manifest } as const;
}

/** Uploads one part as raw bytes, never as multipart/form-data. */
async function putHandler(request: Request, { params }: AttachmentUploadParams) {
	const ctx = await loadContext(request, params);
	if (ctx.error) return ctx.error;
	const { env, user, manifest } = ctx;
	const partNumber = Number(new URL(request.url).searchParams.get("part"));
	const total = Math.ceil(manifest.size / manifest.partSize);
	if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > total) return NextResponse.json({ error: "Invalid part number" }, { status: 400 });
	const expected = partNumber < total ? manifest.partSize : manifest.size - (total - 1) * manifest.partSize;
	const body = await resolveUploadedRequest(env, request, user.id, expected);
	if (!body.body || Number(body.headers.get("content-length")) !== expected) return NextResponse.json({ error: "Invalid part size" }, { status: 400 });
	const upload = env.BUCKET.resumeMultipartUpload(manifest.r2Key, manifest.uploadId);
	const part = await upload.uploadPart(partNumber, body.body);
	await saveAttachmentUpload(env, {
		...manifest,
		parts: [...manifest.parts.filter((item) => item.partNumber !== partNumber), { partNumber, etag: part.etag }],
	});
	return NextResponse.json({ partNumber, etag: part.etag });
}

/** Assembles the parts into the attachment row the draft can send. */
async function postHandler(request: Request, { params }: AttachmentUploadParams) {
	const ctx = await loadContext(request, params);
	if (ctx.error) return ctx.error;
	const { env, db, manifest } = ctx;
	const total = Math.ceil(manifest.size / manifest.partSize);
	if (manifest.parts.length !== total) return NextResponse.json({ error: "Some parts are missing" }, { status: 409 });
	const upload = env.BUCKET.resumeMultipartUpload(manifest.r2Key, manifest.uploadId);
	let object;
	try {
		object = await upload.complete(manifest.parts);
	} catch {
		return NextResponse.json({ error: "Could not complete the upload" }, { status: 400 });
	}

	const maxMb = await getOutboundAttachmentMaxMb(env);
	const existing = await listMessageAttachments(env, manifest.draftId);
	if (existing.length >= MAX_ATTACHMENT_COUNT || outgoingSizeError([...existing.map((attachment) => attachment.size), manifest.size], maxMb)) {
		await env.BUCKET.delete(manifest.r2Key).catch(() => undefined);
		await deleteAttachmentUpload(env, manifest);
		return NextResponse.json({ error: "Draft attachments exceed the allowed count or outgoing size limit" }, { status: 400 });
	}

	const size = object.size || manifest.size;
	try {
		await db.insert(messageAttachments).values({
			id: manifest.attachmentId,
			messageId: manifest.draftId,
			filename: manifest.filename,
			contentType: manifest.type,
			size,
			disposition: "attachment",
			contentId: null,
			r2Key: manifest.r2Key,
		});
	} catch (error) {
		await env.BUCKET.delete(manifest.r2Key).catch(() => undefined);
		await deleteAttachmentUpload(env, manifest);
		throw error;
	}
	await db.update(agentDraftMetadata).set({ revision: sql`${agentDraftMetadata.revision} + 1`, humanEditedAt: new Date() }).where(eq(agentDraftMetadata.draftId, manifest.draftId));
	await deleteAttachmentUpload(env, manifest);
	return NextResponse.json({ attachments: [uploadedAttachment(manifest, size)] });
}

/** Abandons an upload and discards its parts. */
async function deleteHandler(request: Request, { params }: AttachmentUploadParams) {
	const ctx = await loadContext(request, params);
	if (ctx.error) return ctx.error;
	const { env, manifest } = ctx;
	await env.BUCKET.resumeMultipartUpload(manifest.r2Key, manifest.uploadId).abort().catch(() => undefined);
	await deleteAttachmentUpload(env, manifest);
	return NextResponse.json({ ok: true });
}

export const POST = appGate("app-email", postHandler);
export const PUT = appGate("app-email", putHandler);
export const DELETE = appGate("app-email", deleteHandler);
