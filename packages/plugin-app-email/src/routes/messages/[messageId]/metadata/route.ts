import { NextResponse } from "next/server";
import { getCurrentUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { getMessageMetadataForUser } from "@mailflare/plugin-sdk/host/lib/email/inbound";
import type { MessageMetadataRouteParams } from "./types";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

async function getHandler(request: Request, { params }: MessageMetadataRouteParams) {
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

	const { messageId } = await params;
	const metadata = await getMessageMetadataForUser(env, user, messageId);
	if (!metadata) return NextResponse.json({ error: "Not found" }, { status: 404 });
	return NextResponse.json(metadata);
}

export const GET = appGate("app-email", getHandler);
