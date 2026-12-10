import { NextResponse } from "next/server";
import { getCurrentUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { getMessageBodyForUser, getMessageWithBodyForUser } from "@mailflare/plugin-sdk/host/lib/email/inbound";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

type MessageRouteParams = {
	params: Promise<{ messageId: string }>;
};

async function getHandler(request: Request, { params }: MessageRouteParams) {
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) {
		return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
	}

	const { messageId } = await params;
	const view = new URL(request.url).searchParams.get("view");
	const data = view === "body"
		? await getMessageBodyForUser(env, user, messageId)
		: await getMessageWithBodyForUser(env, user, messageId, view === "reader");
	if (!data) {
		return NextResponse.json({ error: "Not found" }, { status: 404 });
	}

	return NextResponse.json(data);
}

export const GET = appGate("app-email", getHandler);
