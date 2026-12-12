import { and, count, eq, inArray, isNull, lte, ne, notInArray, or } from "drizzle-orm";
import type { AppBadge } from "@mailflare/plugin-sdk";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { messages } from "@mailflare/plugin-sdk/host/db/schema";
import { listAccessibleMailboxIds } from "@mailflare/plugin-sdk/host/lib/mailboxes/access";
import { loadPromotionModes } from "@mailflare/plugin-sdk/host/lib/promotions/settings";

/** Unread mail in the inboxes the account can read. Promotions kept in their own list are left out, as in the inbox. */
export async function unreadInboxCount(ctx: Parameters<AppBadge>[0]): Promise<number> {
	const env = ctx.env as CloudflareEnv;
	const db = getDb(env);
	const mailboxIds = await listAccessibleMailboxIds(db, ctx.user as Parameters<typeof listAccessibleMailboxIds>[1]);
	if (!mailboxIds.length) return 0;
	const modes = await loadPromotionModes(db, mailboxIds);
	const separate = mailboxIds.filter((id) => modes.get(id) === "separate");
	const [row] = await db.select({ total: count() }).from(messages).where(and(
		inArray(messages.mailboxId, mailboxIds),
		eq(messages.direction, "inbound"),
		eq(messages.status, "received"),
		eq(messages.read, false),
		isNull(messages.folderId),
		or(isNull(messages.snoozedUntil), lte(messages.snoozedUntil, new Date())),
		separate.length ? or(notInArray(messages.mailboxId, separate), isNull(messages.category), ne(messages.category, "promotions")) : undefined,
	));
	return Number(row?.total) || 0;
}
