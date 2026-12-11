import { NextResponse } from "next/server";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { getCurrentUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { markMessageAsReadForUser } from "@mailflare/plugin-sdk/host/lib/user";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

async function postHandler(
	request: Request,
	{ params }: { params: Promise<{ messageId: string }> },
) {
	const { messageId } = await params;
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) {
		return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
	}

	const success = await markMessageAsReadForUser(env, user, messageId);
	if (!success) {
		return NextResponse.json({ error: "Message not found" }, { status: 404 });
	}

	return NextResponse.json({ success: true });
}

export const POST = appGate("app-email", postHandler);
