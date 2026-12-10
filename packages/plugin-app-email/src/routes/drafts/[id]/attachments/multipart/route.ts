import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { messages } from "@mailflare/plugin-sdk/host/db/schema";
import { requireUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { newId } from "@mailflare/plugin-sdk/host/lib/ids";
import { DRIVE_MAX_PARTS } from "@mailflare/plugin-sdk/host/lib/drive/utils";
import { MAX_ATTACHMENT_COUNT, listMessageAttachments, sanitizeFilename } from "@mailflare/plugin-sdk/host/lib/email/attachments";
import { ATTACHMENT_PART_BYTES, outgoingSizeError } from "@mailflare/plugin-sdk/host/lib/email/attachment-limits";
import { getOutboundAttachmentMaxMb } from "@mailflare/plugin-sdk/host/lib/email/attachment-policy";
import { newAttachmentUpload, saveAttachmentUpload } from "@mailflare/plugin-sdk/host/lib/email/attachment-uploads";
import { userOwnsDraft } from "../../../utils";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

type DraftRouteParams = { params: Promise<{ id: string }> };

/** Starts a multipart upload for a draft file too large to read into one form-data request. */
async function postHandler(request: Request, { params }: DraftRouteParams) {
	const { id } = await params;
	const env = getEnv();
	const user = await requireUser(env, request);
	const db = getDb(env);
	const [draft] = await db.select().from(messages).where(eq(messages.id, id)).limit(1);
	if (!userOwnsDraft(draft, user.id)) return NextResponse.json({ error: "Draft not found" }, { status: 404 });

	const body = await request.json().catch(() => null) as { filename?: unknown; size?: unknown; type?: unknown } | null;
	const filename = typeof body?.filename === "string" ? body.filename : "";
	const size = typeof body?.size === "number" && Number.isInteger(body.size) && body.size > 0 ? body.size : null;
	if (!filename || size === null) return NextResponse.json({ error: "Invalid attachment size" }, { status: 400 });

	const maxMb = await getOutboundAttachmentMaxMb(env);
	if (size > maxMb * 1_000_000) return NextResponse.json({ error: `Each attachment must be ${maxMb} MB or smaller` }, { status: 413 });
	const existing = await listMessageAttachments(env, id);
	if (existing.length >= MAX_ATTACHMENT_COUNT || outgoingSizeError([...existing.map((attachment) => attachment.size), size], maxMb)) {
		return NextResponse.json({ error: "Draft attachments exceed the allowed count or outgoing size limit" }, { status: 400 });
	}

	const partSize = ATTACHMENT_PART_BYTES;
	const parts = Math.ceil(size / partSize);
	if (parts > DRIVE_MAX_PARTS) return NextResponse.json({ error: "File is too large" }, { status: 413 });

	const attachmentId = newId("att");
	const safeFilename = sanitizeFilename(filename);
	const type = typeof body?.type === "string" && body.type ? body.type.slice(0, 255) : "application/octet-stream";
	const r2Key = `attachments/${id}/${attachmentId}/${safeFilename}`;
	const upload = await env.BUCKET.createMultipartUpload(r2Key, {
		httpMetadata: { contentType: type },
		customMetadata: { filename: safeFilename, messageId: id },
	});
	const manifest = newAttachmentUpload({
		ownerId: user.id,
		draftId: id,
		attachmentId,
		filename: safeFilename,
		type,
		size,
		partSize,
		r2Key,
		uploadId: upload.uploadId,
	});
	try {
		await saveAttachmentUpload(env, manifest);
	} catch (error) {
		await upload.abort().catch(() => undefined);
		throw error;
	}
	return NextResponse.json({ id: manifest.id, partSize, parts });
}

export const POST = appGate("app-email", postHandler);
