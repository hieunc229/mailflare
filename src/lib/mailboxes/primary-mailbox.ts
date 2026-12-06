import { and, asc, eq } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { mailboxes, users } from "@/db/schema";

export const PRIMARY_MAILBOX_DELETE_ERROR = "The primary admin's primary mailbox cannot be deleted";

/**
 * The primary admin's primary mailbox: the first personal mailbox they own. It cannot be deleted, and the
 * protection follows the role when it is transferred. Not to be confused with the mailbox at the login
 * email, which carries the account's name and avatar (`isPrimaryMailbox` in profile/identity-utils).
 */
export async function getProtectedMailboxId(db: AppDatabase): Promise<string | null> {
	const [row] = await db
		.select({ id: mailboxes.id })
		.from(mailboxes)
		.innerJoin(users, eq(mailboxes.userId, users.id))
		.where(and(eq(users.isPrimaryAdmin, true), eq(mailboxes.type, "personal")))
		.orderBy(asc(mailboxes.createdAt), asc(mailboxes.id))
		.limit(1);
	return row?.id ?? null;
}
