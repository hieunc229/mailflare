import { and, asc, count, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { conversationLabels, folders, messages } from "@/db/schema";
import { isMissingTableError } from "@/lib/database-errors";
import { newId } from "@/lib/ids";
import { selectInBatches } from "@/lib/db-params";
import { labelledMessages } from "./conditions";
import type { NoteConversation } from "@/lib/notes/types";
import type { LabelChip } from "./types";

const chipColumns = { id: folders.id, name: folders.name, color: folders.color };

/** The labels on one conversation, by name. */
export function listConversationLabels(db: AppDatabase, conversation: NoteConversation): Promise<LabelChip[]> {
	return db
		.selectDistinct(chipColumns)
		.from(conversationLabels)
		.innerJoin(folders, eq(folders.id, conversationLabels.folderId))
		.where(and(eq(conversationLabels.mailboxId, conversation.mailboxId), inArray(conversationLabels.threadKey, conversation.threadKeys)))
		.orderBy(asc(folders.name));
}

/**
 * Puts a label of the conversation's mailbox on it, or takes it off. False when
 * the label belongs to another mailbox. Applying twice is a no-op, and the mail
 * stays where it is.
 */
export async function setConversationLabel(db: AppDatabase, conversation: NoteConversation, labelId: string, applied: boolean): Promise<boolean> {
	const [label] = await db
		.select({ id: folders.id, mailboxId: folders.mailboxId })
		.from(folders)
		.where(eq(folders.id, labelId))
		.limit(1);
	if (!label || label.mailboxId !== conversation.mailboxId) return false;
	const onConversation = and(eq(conversationLabels.folderId, labelId), inArray(conversationLabels.threadKey, conversation.threadKeys));
	if (!applied) {
		await db.delete(conversationLabels).where(onConversation);
		return true;
	}
	const [existing] = await db.select({ id: conversationLabels.id }).from(conversationLabels).where(onConversation).limit(1);
	if (!existing) {
		await db
			.insert(conversationLabels)
			.values({ id: newId("clbl"), folderId: labelId, mailboxId: conversation.mailboxId, threadKey: conversation.threadKey, createdAt: new Date() })
			.onConflictDoNothing();
	}
	return true;
}

/**
 * Records a label chosen by a routing rule. The message itself keeps a null
 * folder id, so it stays in the inbox.
 */
export async function applyFolderLabel(db: AppDatabase, mailboxId: string, threadKey: string, folderId: string): Promise<void> {
	try {
		await db
			.insert(conversationLabels)
			.values({ id: newId("clbl"), folderId, mailboxId, threadKey, createdAt: new Date() })
			.onConflictDoNothing();
	} catch (error) {
		if (isMissingTableError(error)) return;
		throw error;
	}
}

/**
 * The labels of each list row's conversation, by message id. An install that
 * has not applied the migration yet has none.
 */
export async function labelsForRows(
	db: AppDatabase,
	rows: Array<{ id: string; mailboxId: string | null; threadId: string | null }>,
): Promise<Map<string, LabelChip[]>> {
	const result = new Map<string, LabelChip[]>();
	const scoped = rows.filter((row): row is { id: string; mailboxId: string; threadId: string | null } => !!row.mailboxId);
	if (scoped.length === 0) return result;
	const keys = scoped.flatMap((row) => [row.id, ...(row.threadId ? [row.threadId] : [])]);
	const mailboxIds = [...new Set(scoped.map((row) => row.mailboxId))];
	let found: Array<{ mailboxId: string; threadKey: string; id: string; name: string; color: string }>;
	try {
		found = await selectInBatches(keys, (batch) => db
			.select({ mailboxId: conversationLabels.mailboxId, threadKey: conversationLabels.threadKey, id: folders.id, name: folders.name, color: folders.color })
			.from(conversationLabels)
			.innerJoin(folders, eq(folders.id, conversationLabels.folderId))
			.where(and(inArray(conversationLabels.mailboxId, mailboxIds), inArray(conversationLabels.threadKey, batch))));
	} catch (error) {
		if (isMissingTableError(error)) return result;
		throw error;
	}
	if (found.length === 0) return result;
	found.sort((a, b) => a.name.localeCompare(b.name));
	for (const row of scoped) {
		const chips = new Map<string, LabelChip>();
		for (const label of found) {
			if (label.mailboxId === row.mailboxId && (label.threadKey === row.id || label.threadKey === row.threadId)) {
				chips.set(label.id, { id: label.id, name: label.name, color: label.color });
			}
		}
		if (chips.size > 0) result.set(row.id, [...chips.values()]);
	}
	return result;
}

/** Unread and total inbox messages carrying each label, for the sidebar badges. */
export async function countInboxLabels(db: AppDatabase, scope: SQL): Promise<Record<string, { total: number; unread: number }>> {
	const counts: Record<string, { total: number; unread: number }> = {};
	try {
		// UNION drops a message matched both by its thread id and by its own id.
		const pairs = labelledMessages(sql`${conversationLabels.folderId} AS label_id, ${messages.id} AS message_id`, undefined, sql`UNION`);
		const rows = await db
			.select({ folderId: sql<string>`labelled.label_id`, read: messages.read, total: count() })
			.from(sql`(${pairs}) AS labelled`)
			.crossJoin(messages)
			.where(and(
				eq(messages.id, sql`labelled.message_id`),
				scope,
				eq(messages.direction, "inbound"),
				eq(messages.status, "received"),
				isNull(messages.folderId),
				or(isNull(messages.snoozedUntil), lte(messages.snoozedUntil, new Date())),
			))
			.groupBy(sql`labelled.label_id`, messages.read);
		for (const row of rows) {
			const entry = counts[row.folderId] ?? { total: 0, unread: 0 };
			const weight = Number(row.total) || 0;
			entry.total += weight;
			if (!row.read) entry.unread += weight;
			counts[row.folderId] = entry;
		}
	} catch (error) {
		if (isMissingTableError(error)) return counts;
		throw error;
	}
	return counts;
}
