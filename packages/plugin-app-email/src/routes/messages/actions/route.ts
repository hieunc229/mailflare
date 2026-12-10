import { NextResponse } from "next/server";
import { getCurrentUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import {
	MessageActionError,
	applyMessageActionForUser,
	undoMessageActionForUser,
} from "@mailflare/plugin-sdk/host/lib/messages/actions/service";
import type { MessageActionInput } from "@mailflare/plugin-sdk/host/lib/messages/actions/types";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

type ActionRequest = (Partial<MessageActionInput> & { op?: "apply" | "undo"; token?: string }) | null;

async function postHandler(request: Request) {
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

	const payload = (await request.json().catch(() => null)) as ActionRequest;
	if (!payload) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

	try {
		if (payload.op === "undo") {
			if (typeof payload.token !== "string" || !payload.token) {
				return NextResponse.json({ error: "Undo token is required" }, { status: 400 });
			}
			return NextResponse.json(await undoMessageActionForUser(env, user, payload.token));
		}

		if (!payload.action || !Array.isArray(payload.messageIds)) {
			return NextResponse.json({ error: "Invalid message action" }, { status: 400 });
		}
		return NextResponse.json(await applyMessageActionForUser(env, user, {
			action: payload.action,
			messageIds: payload.messageIds,
			folderId: payload.folderId,
			snoozedUntil: payload.snoozedUntil,
		}));
	} catch (error) {
		if (error instanceof MessageActionError) {
			return NextResponse.json({ error: error.message }, { status: error.status });
		}
		throw error;
	}
}

export const POST = appGate("app-email", postHandler);
