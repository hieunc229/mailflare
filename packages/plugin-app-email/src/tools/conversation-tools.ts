import type { ToolEntry } from "@mailflare/plugin-sdk";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { folders, messages } from "@mailflare/plugin-sdk/host/db/schema";
import { cancelScheduledSend, getScheduledTime } from "@mailflare/plugin-sdk/host/lib/email/scheduled";
import { listConversationLabels, setConversationLabel } from "@mailflare/plugin-sdk/host/lib/labels/service";
import { getMailboxAccessLevel } from "@mailflare/plugin-sdk/host/lib/mailboxes/access";
import { addConversationNote, conversationForUser, CONVERSATION_NOTE_MAX_LENGTH, deleteConversationNote, listConversationNotes, updateConversationNote } from "@mailflare/plugin-sdk/host/lib/notes/service";
import { ToolFailure } from "@mailflare/plugin-sdk/host/lib/tools/errors";
import type { ToolRunContext } from "@mailflare/plugin-sdk/host/lib/tools/types";

/** MCP-only tools on a conversation: scheduled sends, notes and labels. */

const message = z.object({ messageId: z.string() });
const noteHtml = z.string().trim().min(1).max(CONVERSATION_NOTE_MAX_LENGTH);

/** The conversation of `messageId` when it is in the context's mailbox and the key's user may read it. */
async function noteConversation(context: ToolRunContext, messageId: string) {
	const db = getDb(context.env);
	const conversation = await conversationForUser(db, context.user, messageId);
	if (conversation?.mailboxId !== context.mailboxId) throw new ToolFailure("Email not found");
	return { db, conversation };
}

const hints = (readOnly: boolean, destructive = false) => ({ readOnly, destructive, openWorld: false });

export const conversationTools: ToolEntry[] = [
	{
		name: "get_scheduled_send",
		description: "Get when a scheduled email (from the scheduled folder) will be sent.",
		inputSchema: message,
		assistant: false,
		mcp: { scope: "mcp:read", mailbox: true, quiet: true },
		run: async (context: ToolRunContext, { messageId }: { messageId: string }) => {
			const db = getDb(context.env);
			const [row] = await db.select({ mailboxId: messages.mailboxId, status: messages.status }).from(messages).where(eq(messages.id, messageId)).limit(1);
			const scheduledAt = row?.mailboxId === context.mailboxId && row.status === "queued" ? await getScheduledTime(db, messageId) : null;
			if (!scheduledAt) throw new ToolFailure("Scheduled email not found");
			return { messageId, scheduledAt: scheduledAt.toISOString() };
		},
	},
	{
		name: "cancel_scheduled_send",
		description: "Cancel a scheduled email before it is sent. It returns to Drafts and is not sent.",
		inputSchema: message,
		assistant: false,
		mcp: { scope: "mcp:draft", mailbox: true, quiet: true },
		run: async (context: ToolRunContext, { messageId }: { messageId: string }) => {
			const db = getDb(context.env);
			const [row] = await db.select({ mailboxId: messages.mailboxId, status: messages.status, userId: messages.userId }).from(messages).where(eq(messages.id, messageId)).limit(1);
			if (row?.mailboxId !== context.mailboxId || row.status !== "queued") throw new ToolFailure("Scheduled email not found");
			// Cancelling a send needs a sending right on the mailbox, as in the web route; read access is not enough.
			const access = await getMailboxAccessLevel(db, context.user, context.mailboxId);
			if (!access?.canSendAs && !access?.canSendOnBehalf) throw new ToolFailure("Permission denied");
			if (!(await cancelScheduledSend(db, messageId))) throw new ToolFailure("This email is already being sent");
			// The draft goes back to its author alone; a colleague who cancelled it gets no id they cannot open.
			return { messageId, status: "cancelled", ...(row.userId === context.user.id ? { draftId: messageId } : {}) };
		},
	},
	{
		name: "list_conversation_notes",
		description: "List the notes on the conversation containing an email, oldest first. Notes are written by people who can read the mailbox; they are never sent.",
		inputSchema: message,
		assistant: false,
		mcp: { scope: "mcp:read", mailbox: true, untrusted: true, ...hints(true) },
		run: async (context: ToolRunContext, { messageId }: { messageId: string }) => {
			const { db, conversation } = await noteConversation(context, messageId);
			return { messageId, notes: await listConversationNotes(db, conversation, context.user.id) };
		},
	},
	{
		name: "add_conversation_note",
		description: "Add a note to the conversation containing an email. Everyone who can read the mailbox sees it above the thread, under this key's user. Set attachToMessage to make the note about that one email.",
		inputSchema: message.extend({ html: noteHtml, attachToMessage: z.boolean().optional() }),
		assistant: false,
		mcp: { scope: "mcp:organize", mailbox: true, untrusted: true, ...hints(false) },
		run: async (context: ToolRunContext, { messageId, html, attachToMessage }: { messageId: string; html: string; attachToMessage?: boolean }) => {
			const { db, conversation } = await noteConversation(context, messageId);
			return { messageId, note: await addConversationNote(db, conversation, context.user.id, { html, attachToMessage }) };
		},
	},
	{
		name: "update_conversation_note",
		description: "Replace the text of a note this key's user wrote, named by the noteId that list_conversation_notes or add_conversation_note returned.",
		inputSchema: message.extend({ noteId: z.string(), html: noteHtml }),
		assistant: false,
		mcp: { scope: "mcp:organize", mailbox: true, untrusted: true, ...hints(false) },
		run: async (context: ToolRunContext, { messageId, noteId, html }: { messageId: string; noteId: string; html: string }) => {
			const { db, conversation } = await noteConversation(context, messageId);
			const result = await updateConversationNote(db, conversation, context.user.id, noteId, html);
			if (!result.ok) throw new ToolFailure(result.error === "forbidden" ? "Only the author can change this note" : "Note not found");
			return { messageId, note: result.note };
		},
	},
	{
		name: "delete_conversation_note",
		description: "Delete a note from a conversation. The author may delete their note, and so may a user with full access to the mailbox.",
		inputSchema: message.extend({ noteId: z.string() }),
		assistant: false,
		mcp: { scope: "mcp:organize", mailbox: true, ...hints(false, true) },
		run: async (context: ToolRunContext, { messageId, noteId }: { messageId: string; noteId: string }) => {
			const { db, conversation } = await noteConversation(context, messageId);
			const result = await deleteConversationNote(db, conversation, context.user.id, noteId);
			if (!result.ok) throw new ToolFailure(result.error === "forbidden" ? "Only the author or a mailbox manager can delete this note" : "Note not found");
			return { messageId, noteId, deleted: true };
		},
	},
	{
		name: "list_labels",
		description: "List the labels of a mailbox. A label is a coloured name on a conversation. Applying one does not move the mail.",
		inputSchema: z.object({}),
		assistant: false,
		mcp: { scope: "mcp:read", mailbox: true, ...hints(true) },
		run: async (context: ToolRunContext) => {
			const db = getDb(context.env);
			const access = await getMailboxAccessLevel(db, context.user, context.mailboxId);
			if (!access?.canRead) throw new ToolFailure("Permission denied");
			return { labels: await db.select({ id: folders.id, name: folders.name, color: folders.color }).from(folders).where(eq(folders.mailboxId, context.mailboxId)).orderBy(asc(folders.name)) };
		},
	},
	{
		name: "set_conversation_label",
		description: "Apply or remove a label on the conversation containing an email. The mail stays where it is. labelId comes from list_labels.",
		inputSchema: message.extend({ labelId: z.string(), applied: z.boolean() }),
		assistant: false,
		mcp: { scope: "mcp:organize", mailbox: true, idempotent: true, ...hints(false) },
		run: async (context: ToolRunContext, { messageId, labelId, applied }: { messageId: string; labelId: string; applied: boolean }) => {
			const { db, conversation } = await noteConversation(context, messageId);
			const access = await getMailboxAccessLevel(db, context.user, context.mailboxId);
			if (!access?.canSendOnBehalf) throw new ToolFailure("Permission denied");
			if (!(await setConversationLabel(db, conversation, labelId, applied))) throw new ToolFailure("Label not found");
			return { messageId, labels: await listConversationLabels(db, conversation) };
		},
	},
];
