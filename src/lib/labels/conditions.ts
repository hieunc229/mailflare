import { inArray, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { conversationLabels, folders, messages } from "@/db/schema";

/**
 * Selects `columns` for every message whose conversation carries a label of its
 * own mailbox. A conversation is keyed by its thread id, or by the message id
 * when it was never threaded, so each is a branch of its own.
 *
 * The query starts from the labels and looks their messages up, so its cost
 * follows the number of labelled conversations, not the size of the mailbox.
 * CROSS JOIN keeps SQLite from reversing that order, and the thread branch is
 * covered by `messages_thread_idx`.
 */
export function labelledMessages(columns: SQL, labelFilter?: SQL, union: SQL = sql`UNION ALL`): SQL {
	const branch = (match: SQL) => sql`SELECT ${columns} FROM ${conversationLabels} CROSS JOIN ${messages} WHERE ${messages.mailboxId} = ${conversationLabels.mailboxId} AND ${match}${labelFilter ? sql` AND ${labelFilter}` : sql``}`;
	return sql`${branch(sql`${messages.threadId} = ${conversationLabels.threadKey}`)} ${union} ${branch(sql`${messages.id} = ${conversationLabels.threadKey}`)}`;
}

const conversationHasLabel = (labelFilter: SQL): SQL => inArray(messages.id, sql`(${labelledMessages(sql`${messages.id}`, labelFilter)})`);

export const hasLabelId = (labelId: string) => conversationHasLabel(sql`${conversationLabels.folderId} = ${labelId}`);

/** `label:name` in search: names match without regard to case. */
export const hasLabelNamed = (name: string) =>
	conversationHasLabel(sql`${conversationLabels.folderId} IN (SELECT ${folders.id} FROM ${folders} WHERE lower(${folders.name}) = ${name.toLowerCase()})`);
