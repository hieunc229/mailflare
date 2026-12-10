import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { messages } from "@mailflare/plugin-sdk/host/db/schema";
import { getCurrentUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { getMailboxAccessLevel } from "@mailflare/plugin-sdk/host/lib/mailboxes/access";
import { isOthersDraft } from "@mailflare/plugin-sdk/host/lib/email/draft-access";
import { cancelScheduledSend, getScheduledTime } from "@mailflare/plugin-sdk/host/lib/email/scheduled";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

/**
 * Cancels a scheduled send and returns the message to Drafts. Deleting the job is
 * what stops delivery: the queue consumer skips messages whose job is gone. The draft belongs to the
 * message's author; the answer never names it, so a colleague who cancels is not pointed at a draft they cannot open.
 */
async function postHandler(
	request: Request,
	{ params }: { params: Promise<{ messageId: string }> },
) {
	const { messageId } = await params;
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

	const db = getDb(env);
	const [message] = await db
		.select({ id: messages.id, mailboxId: messages.mailboxId, direction: messages.direction, status: messages.status, userId: messages.userId, privateDraft: messages.privateDraft })
		.from(messages)
		.where(eq(messages.id, messageId))
		.limit(1);
	if (!message?.mailboxId || isOthersDraft(message, user.id)) return NextResponse.json({ error: "Message not found" }, { status: 404 });

	const access = await getMailboxAccessLevel(db, user, message.mailboxId);
	if (!access?.canRead) return NextResponse.json({ error: "Message not found" }, { status: 404 });
	if (!access.canSendAs && !access.canSendOnBehalf) {
		return NextResponse.json({ error: "You cannot cancel sends from this mailbox" }, { status: 403 });
	}

	if (message.direction !== "outbound" || message.status !== "queued" || !(await getScheduledTime(db, message.id))) {
		return NextResponse.json({ error: "This message is not scheduled" }, { status: 409 });
	}
	if (!(await cancelScheduledSend(db, message.id))) {
		return NextResponse.json({ error: "This message is already being sent" }, { status: 409 });
	}
	return NextResponse.json({ ok: true });
}

export const POST = appGate("app-email", postHandler);
