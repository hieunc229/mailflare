import { NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { agentDraftMetadata, messages } from "@mailflare/plugin-sdk/host/db/schema";
import { requireUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { deleteMessageAttachment } from "@mailflare/plugin-sdk/host/lib/email/attachments";
import { userOwnsDraft } from "../../../utils";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

type DraftAttachmentRouteParams = {
	params: Promise<{ id: string; attachmentId: string }>;
};

/** Drop one file from a draft, e.g. an attachment carried over by Forward the user does not want to send. */
async function deleteHandler(request: Request, { params }: DraftAttachmentRouteParams) {
	const { id, attachmentId } = await params;
	const env = getEnv();
	const user = await requireUser(env, request);
	const db = getDb(env);
	const [draft] = await db.select().from(messages).where(eq(messages.id, id)).limit(1);

	if (!userOwnsDraft(draft, user.id)) {
		return NextResponse.json({ error: "Draft not found" }, { status: 404 });
	}

	const removed = await deleteMessageAttachment(env, id, attachmentId);
	if (!removed) {
		return NextResponse.json({ error: "Attachment not found" }, { status: 404 });
	}
	await db.update(agentDraftMetadata).set({ revision: sql`${agentDraftMetadata.revision} + 1`, humanEditedAt: new Date() }).where(eq(agentDraftMetadata.draftId, id));
	return NextResponse.json({ ok: true });
}

export const DELETE = appGate("app-email", deleteHandler);
