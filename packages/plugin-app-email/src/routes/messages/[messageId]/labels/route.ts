import { NextResponse } from "next/server";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { getCurrentUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { isMissingTableError } from "@mailflare/plugin-sdk/host/lib/database-errors";
import { listConversationLabels, setConversationLabel } from "@mailflare/plugin-sdk/host/lib/labels/service";
import { getMailboxAccessLevel } from "@mailflare/plugin-sdk/host/lib/mailboxes/access";
import { conversationForUser } from "@mailflare/plugin-sdk/host/lib/notes/service";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

type RouteContext = { params: Promise<{ messageId: string }> };

const migrationRequired = () =>
	NextResponse.json({ error: "Apply pending database migrations first", code: "MIGRATION_REQUIRED" }, { status: 409 });

async function load(request: Request, messageId: string) {
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
	const db = getDb(env);
	const conversation = await conversationForUser(db, user, messageId);
	if (!conversation) return { error: NextResponse.json({ error: "Message not found" }, { status: 404 }) };
	return { user, db, conversation };
}

async function getHandler(request: Request, context: RouteContext) {
	const loaded = await load(request, (await context.params).messageId);
	if ("error" in loaded) return loaded.error;
	try {
		return NextResponse.json({ labels: await listConversationLabels(loaded.db, loaded.conversation) });
	} catch (error) {
		if (isMissingTableError(error)) return NextResponse.json({ labels: [] });
		throw error;
	}
}

/** Applies or removes a label. The same floor as starring: more than read-only. Nothing moves. */
async function putHandler(request: Request, context: RouteContext) {
	const loaded = await load(request, (await context.params).messageId);
	if ("error" in loaded) return loaded.error;
	const access = await getMailboxAccessLevel(loaded.db, loaded.user, loaded.conversation.mailboxId);
	if (!access?.canSendOnBehalf) {
		return NextResponse.json({ error: "You cannot change messages in this mailbox" }, { status: 403 });
	}
	const body = (await request.json().catch(() => null)) as { labelId?: unknown; applied?: unknown } | null;
	const labelId = typeof body?.labelId === "string" ? body.labelId : "";
	if (!labelId || typeof body?.applied !== "boolean") {
		return NextResponse.json({ error: "Label is required" }, { status: 400 });
	}
	try {
		const applied = await setConversationLabel(loaded.db, loaded.conversation, labelId, body.applied);
		if (!applied) return NextResponse.json({ error: "Label not found" }, { status: 404 });
		return NextResponse.json({ labels: await listConversationLabels(loaded.db, loaded.conversation) });
	} catch (error) {
		if (isMissingTableError(error)) return migrationRequired();
		throw error;
	}
}

export const GET = appGate("app-email", getHandler);
export const PUT = appGate("app-email", putHandler);
