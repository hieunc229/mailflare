import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { getAvatarImageResponse } from "@mailflare/plugin-sdk/host/lib/avatar-images";
import { noteAuthorAvatarKey } from "@mailflare/plugin-sdk/host/lib/notes/service";
import { loadNoteConversation } from "../../utils";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

type RouteContext = { params: Promise<{ messageId: string; userId: string }> };

/** Profile picture of someone who wrote a note in this conversation; nobody else's is served. */
async function getHandler(request: Request, context: RouteContext) {
	const { messageId, userId } = await context.params;
	const loaded = await loadNoteConversation(request, messageId);
	if ("error" in loaded) return loaded.error;
	const avatarKey = await noteAuthorAvatarKey(loaded.db, loaded.conversation, userId);
	if (!avatarKey) return new Response("Not found", { status: 404 });
	return getAvatarImageResponse(request, getEnv().BUCKET, avatarKey);
}

export const GET = appGate("app-email", getHandler);
