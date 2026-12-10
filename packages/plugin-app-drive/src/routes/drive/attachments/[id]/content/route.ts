import { eq } from "drizzle-orm";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { messageAttachments } from "@mailflare/plugin-sdk/host/db/schema";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { requireSessionUser } from "@mailflare/plugin-sdk/host/lib/api/auth";
import { assessStoredAttachment, getAttachmentForUser } from "@mailflare/plugin-sdk/host/lib/email/attachments";
import { driveAccessError } from "@mailflare/plugin-sdk/host/lib/drive/auth";
import { streamDriveFile } from "@mailflare/plugin-sdk/host/lib/drive/content";
import { getInlineContentType } from "@mailflare/plugin-sdk/host/lib/http/content-type";
import type { DriveRow } from "@mailflare/plugin-sdk/host/lib/drive/types";
import type { DriveItemParams } from "../../../items/[id]/types";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

/** Streams an email attachment for the Drive preview, with range support and a CSP that lets PDFs render. */
async function getHandler(request: Request, { params }: DriveItemParams) {
	const { id } = await params;
	const env = getEnv();
	const { user, error } = await requireSessionUser(env, request);
	if (error) return error;
	const denied = driveAccessError(user);
	if (denied) return denied;
	const [row] = await getDb(env).select({ messageId: messageAttachments.messageId }).from(messageAttachments).where(eq(messageAttachments.id, id)).limit(1);
	const result = row ? await getAttachmentForUser(env, user, row.messageId, id) : null;
	if (!result) return new Response("Not found", { status: 404 });
	const { attachment } = result;
	const file: DriveRow = { id: attachment.id, ownerId: row.messageId, parentId: null, kind: "file", name: attachment.filename, r2Key: attachment.r2Key, size: attachment.size, contentType: attachment.contentType, uploadId: null, uploadPartSize: null, uploadFingerprint: null, linkToken: null, trashedAt: null, createdAt: attachment.createdAt, updatedAt: attachment.createdAt };
	const url = new URL(request.url);
	const download = url.searchParams.get("download") === "1";
	// The same gate as the reader's download: a flagged file is sent only after the user has seen why.
	if ((download || !getInlineContentType(attachment.contentType)) && url.searchParams.get("acknowledge") !== "1") {
		const risk = await assessStoredAttachment(env, { filename: attachment.filename, type: attachment.contentType, size: attachment.size, r2Key: attachment.r2Key });
		if (risk.level !== "ok") {
			return Response.json({ error: "This file is flagged. Review the warning before downloading it.", risk }, { status: 409, headers: { "Cache-Control": "private, no-store" } });
		}
	}
	return streamDriveFile(env, request, file, download);
}

export const GET = appGate("app-drive", getHandler);
