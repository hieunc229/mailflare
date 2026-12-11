import { NextResponse } from "next/server";
import { isMissingTableError } from "@mailflare/plugin-sdk/host/lib/database-errors";
import { deleteConversationNote, updateConversationNote } from "@mailflare/plugin-sdk/host/lib/notes/service";
import { loadNoteConversation, migrationRequired, noteChangeError, readNoteHtml } from "../utils";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

type RouteContext = { params: Promise<{ messageId: string; noteId: string }> };

/** Replaces the text of the caller's own note. */
async function patchHandler(request: Request, context: RouteContext) {
	const { messageId, noteId } = await context.params;
	const loaded = await loadNoteConversation(request, messageId);
	if ("error" in loaded) return loaded.error;
	const input = await readNoteHtml(request);
	if ("error" in input) return input.error;
	try {
		const result = await updateConversationNote(loaded.db, loaded.conversation, loaded.user.id, noteId, input.html);
		return result.ok ? NextResponse.json({ note: result.note }) : noteChangeError(result.error);
	} catch (error) {
		if (isMissingTableError(error)) return migrationRequired();
		throw error;
	}
}

async function deleteHandler(request: Request, context: RouteContext) {
	const { messageId, noteId } = await context.params;
	const loaded = await loadNoteConversation(request, messageId);
	if ("error" in loaded) return loaded.error;
	try {
		const result = await deleteConversationNote(loaded.db, loaded.conversation, loaded.user.id, noteId);
		return result.ok ? NextResponse.json({ ok: true }) : noteChangeError(result.error);
	} catch (error) {
		if (isMissingTableError(error)) return migrationRequired();
		throw error;
	}
}

export const PATCH = appGate("app-email", patchHandler);
export const DELETE = appGate("app-email", deleteHandler);
