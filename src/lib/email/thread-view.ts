import { openAccountMessage } from "@/lib/mail-accounts";
import { and, asc, eq, getTableColumns, inArray, isNull, ne, notInArray, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { messageAttachments, messages } from "@/db/schema";
import { getContactCardMap } from "@/lib/contacts/service";
import { getPartyDisplayName } from "@/lib/contacts/utils";
import { getFirstEmailAddressEntry, normalizeEmailAddress } from "@/lib/email/address";
import { draftsVisibleTo, isOthersDraft } from "@/lib/email/draft-access";
import { getMailboxAccessLevel } from "@/lib/mailboxes/access";
import type { SessionUser } from "@/lib/auth/types";
import type { ThreadAnchor } from "./thread-view-types";

const summaryColumns = { ...getTableColumns(messages), textBody: sql<null>`null`, htmlBody: sql<null>`null` };

/**
 * The conversation a message belongs to: every stored message in the same
 * mailbox sharing its thread id, oldest first. Drafts and trashed messages are
 * left out, matching what threaded clients show. Bodies come along so the
 * reader can expand any message without another round trip.
 */
/** The R2 key is an internal pointer and never leaves the server. */
function withoutRawKey<T extends { rawR2Key: string | null }>(row: T): Omit<T, "rawR2Key"> {
	const copy: Partial<T> = { ...row };
	delete copy.rawR2Key;
	return copy as Omit<T, "rawR2Key">;
}

export async function getMessageThreadForUser(env: CloudflareEnv, user: SessionUser, messageId: string) {
	const db = getDb(env);
	const [message] = await db
		.select({ mailboxId: messages.mailboxId, userId: messages.userId, threadId: messages.threadId, status: messages.status, privateDraft: messages.privateDraft, fromAddr: messages.fromAddr, toAddr: messages.toAddr })
		.from(messages)
		.where(eq(messages.id, messageId))
		.limit(1);
	if (!message?.mailboxId || isOthersDraft(message, user.id)) return null;
	const access = await getMailboxAccessLevel(db, user, message.mailboxId);
	if (!access?.canRead) return null;
	await openAccountMessage(env, messageId);

	const { threadId, messages: items } = await getMessageThreadForAnchor(env, { ...message, id: messageId, mailboxId: message.mailboxId, viewerId: user.id }, false);
	return { threadId, messages: items };
}

/** The reader has already authorized its anchor. Share its contact and attachment lookups with the thread. */
export async function getMessageThreadForAnchor(env: CloudflareEnv, message: ThreadAnchor, summaryOnly: boolean) {
	const db = getDb(env);
	const messageId = message.id;
	const rows = message.threadId
		? await db
				.select(summaryOnly ? summaryColumns : getTableColumns(messages))
				.from(messages)
				.where(
					and(
						eq(messages.mailboxId, message.mailboxId),
						eq(messages.threadId, message.threadId),
						notInArray(messages.status, ["draft", "trash"]),
						// Another user's draft filed under Archive or a folder is still their private draft.
						draftsVisibleTo(message.viewerId),
						// Spam stays out of a conversation unless it is the message being opened.
						or(ne(messages.status, "spam"), eq(messages.id, messageId)),
					),
				)
				.orderBy(asc(messages.createdAt))
				.limit(200)
		: await db.select().from(messages).where(eq(messages.id, messageId)).limit(1);

	const includesAnchor = rows.some((row) => row.id === messageId);
	const enrichmentRows = summaryOnly && !includesAnchor ? [...rows, message] : rows;
	const ids = enrichmentRows.map((row) => row.id);
	const attachmentQuery = ids.length ? listThreadAttachments(db, ids) : null;
	const [attachmentRows, contactMap] = await Promise.all([
		attachmentQuery ?? Promise.resolve([]),
		getContactCardMap(
			env,
			message.userId,
			enrichmentRows.flatMap((row) => [row.fromAddr, getFirstEmailAddressEntry(row.toAddr)]),
		),
	]);
	const attachmentsByMessage = new Map<string, typeof attachmentRows>();
	for (const attachment of attachmentRows) {
		const list = attachmentsByMessage.get(attachment.messageId) ?? [];
		list.push(attachment);
		attachmentsByMessage.set(attachment.messageId, list);
	}

	function enrich(row: Pick<ThreadAnchor, "id" | "fromAddr" | "toAddr">) {
		const contact = contactMap.get(normalizeEmailAddress(row.fromAddr));
		const firstTo = getFirstEmailAddressEntry(row.toAddr);
		return {
			fromContactName: getPartyDisplayName(row.fromAddr, contact),
			fromContactHasAvatar: contact?.hasAvatar ?? false,
			toContactName: getPartyDisplayName(firstTo, contactMap.get(normalizeEmailAddress(firstTo))),
			attachments: attachmentsByMessage.get(row.id) ?? [],
		};
	}

	return {
		threadId: message.threadId,
		anchor: enrich(message),
		messages: rows.map((row) => ({
			...withoutRawKey(row),
			// The open message's body travels in the detail portion of the response.
			...(row.id === messageId ? { textBody: null, htmlBody: null } : {}),
			...(summaryOnly && row.id !== messageId ? { bodyDeferred: true } : {}),
			...enrich(row),
		})),
	};
}

// D1 caps bound parameters per statement at 100 and a thread can hold up to 200 messages.
const ATTACHMENT_ID_CHUNK = 90;

/** Attachments for the given messages, queried in chunks that fit D1's parameter limit. */
async function listThreadAttachments(db: ReturnType<typeof getDb>, ids: string[]) {
	const chunks: string[][] = [];
	for (let offset = 0; offset < ids.length; offset += ATTACHMENT_ID_CHUNK) chunks.push(ids.slice(offset, offset + ATTACHMENT_ID_CHUNK));
	const results = await Promise.all(chunks.map((chunk) => db
		.select({
			id: messageAttachments.id,
			messageId: messageAttachments.messageId,
			filename: messageAttachments.filename,
			type: messageAttachments.contentType,
			size: messageAttachments.size,
			disposition: messageAttachments.disposition,
			contentId: messageAttachments.contentId,
		})
		.from(messageAttachments)
		.where(and(inArray(messageAttachments.messageId, chunk), isNull(messageAttachments.trashedAt)))));
	return results.flat();
}
