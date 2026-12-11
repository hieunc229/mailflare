import { NextResponse } from "next/server";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { getCurrentUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { listDueFollowUps } from "@mailflare/plugin-sdk/host/lib/follow-ups/service";
import { getMailboxAccessLevel } from "@mailflare/plugin-sdk/host/lib/mailboxes/access";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

/** Reminders of the signed-in user that came due without a reply. */
async function getHandler(request: Request) {
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
	const mailboxId = new URL(request.url).searchParams.get("mailboxId");
	if (mailboxId) {
		const access = await getMailboxAccessLevel(getDb(env), user, mailboxId);
		if (!access?.canRead) return NextResponse.json({ error: "Mailbox not found" }, { status: 404 });
	}
	return NextResponse.json({ followUps: await listDueFollowUps(env, user.id, mailboxId) });
}

export const GET = appGate("app-email", getHandler);
