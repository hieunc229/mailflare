import { NextResponse } from "next/server";
import { and, asc, desc, eq, gt, inArray, isNull, lt, lte, notInArray, or } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { AppDatabase } from "@mailflare/plugin-sdk/host/db";
import { scheduledMessageCondition } from "@mailflare/plugin-sdk/host/lib/email/scheduled";
import { draftsVisibleTo } from "@mailflare/plugin-sdk/host/lib/email/draft-access";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { messages } from "@mailflare/plugin-sdk/host/db/schema";
import { getCurrentUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { categoryScopeCondition } from "@mailflare/plugin-sdk/host/lib/promotions/settings";
import { hasLabelId } from "@mailflare/plugin-sdk/host/lib/labels/conditions";
import { getMailboxAccessLevel, listAccessibleMailboxIds } from "@mailflare/plugin-sdk/host/lib/mailboxes/access";
import type { MessageFolder } from "@mailflare/plugin-sdk/host/hooks/types";
import type { MessageNavigationEntry } from "@mailflare/plugin-sdk/host/app/api/messages/navigation/types";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

const folders: MessageFolder[] = ["inbox", "promotions", "starred", "snoozed", "sent", "scheduled", "archived", "spam", "trash"];

async function getHandler(request: Request) {
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

	const params = new URL(request.url).searchParams;
	const folder = params.get("folder") as MessageFolder | null;
	if (!folder || !folders.includes(folder)) {
		return NextResponse.json({ error: "Invalid folder" }, { status: 400 });
	}

	const mailboxId = params.get("mailboxId");
	const folderId = params.get("folderId");
	const labelId = params.get("labelId");
	const grouped = params.get("group") === "thread";
	const around = params.get("around");
	const windowSize = Math.min(Math.max(Number(params.get("limit") ?? 250) || 250, 25), 1000);
	if (folder === "promotions" && folderId) return NextResponse.json({ error: "Invalid folder" }, { status: 400 });
	const db = getDb(env);
	const conditions: SQL[] = [];
	// The mailboxes the request can see: the promotions modes below are looked up for exactly these.
	let scope: string[] = [];
	if (mailboxId) {
		const access = await getMailboxAccessLevel(db, user, mailboxId);
		if (!access?.canRead) return NextResponse.json({ error: "Mailbox not found" }, { status: 404 });
		conditions.push(eq(messages.mailboxId, mailboxId));
		scope = [mailboxId];
	} else {
		const accessibleIds = await listAccessibleMailboxIds(db, user);
		scope = accessibleIds;
		conditions.push(accessibleIds.length > 0
			? inArray(messages.mailboxId, accessibleIds)
			: eq(messages.userId, user.id));
	}

	conditions.push(draftsVisibleTo(user.id));

	if (folder === "inbox") {
		conditions.push(eq(messages.direction, "inbound"));
		conditions.push(eq(messages.status, "received"));
		if (!folderId) {
			conditions.push(isNull(messages.folderId));
			conditions.push(or(isNull(messages.snoozedUntil), lte(messages.snoozedUntil, new Date()))!);
			// Same predicate as the list, so reader prev/next never steps onto a row the list hides.
			const hidden = await categoryScopeCondition(db, scope, "inbox");
			if (hidden) conditions.push(hidden);
		}
	} else if (folder === "promotions") {
		conditions.push(eq(messages.status, "received"));
		conditions.push(isNull(messages.folderId));
		conditions.push(or(isNull(messages.snoozedUntil), lte(messages.snoozedUntil, new Date()))!);
		conditions.push((await categoryScopeCondition(db, scope, "promotions"))!);
	} else if (folder === "starred") {
		conditions.push(eq(messages.starred, true));
		conditions.push(notInArray(messages.status, ["trash", "spam"]));
	} else if (folder === "snoozed") {
		conditions.push(eq(messages.status, "received"));
		conditions.push(isNull(messages.folderId));
		conditions.push(gt(messages.snoozedUntil, new Date()));
	} else if (folder === "sent") {
		conditions.push(eq(messages.direction, "outbound"));
		conditions.push(eq(messages.status, "sent"));
	} else if (folder === "scheduled") {
		conditions.push(scheduledMessageCondition(db));
	} else {
		conditions.push(eq(messages.status, folder));
	}
	if (folderId) conditions.push(eq(messages.folderId, folderId));
	if (labelId) conditions.push(hasLabelId(labelId));

	const { rows, hasNewer, hasOlder } = await loadNavigationRows(db, conditions, around, windowSize);

	const entries: MessageNavigationEntry[] = [];
	if (grouped) {
		const byThread = new Map<string, MessageNavigationEntry>();
		for (const row of rows) {
			const key = row.threadId ?? row.id;
			const unread = row.direction === "inbound" && !row.read;
			const existing = byThread.get(key);
			if (existing) existing.unread ||= unread;
			else byThread.set(key, { id: row.id, unread });
		}
		// push(...spread) passes each entry as an argument and RangeErrors on
		// large folders (~100k+ messages); append in a loop instead.
		for (const entry of byThread.values()) entries.push(entry);
	} else {
		for (const row of rows) {
			entries.push({ id: row.id, unread: row.direction === "inbound" && !row.read });
		}
	}

	return NextResponse.json({ messages: entries, hasNewer, hasOlder });
}

const NAV_COLUMNS = {
	id: messages.id,
	read: messages.read,
	direction: messages.direction,
	threadId: messages.threadId,
};

type NavigationRow = {
	id: string;
	read: boolean;
	direction: "inbound" | "outbound";
	threadId: string | null;
};

type NavigationRows = {
	rows: NavigationRow[];
	hasNewer: boolean;
	hasOlder: boolean;
};

async function loadNavigationRows(
	db: AppDatabase,
	conditions: SQL[],
	around: string | null,
	windowSize: number,
): Promise<NavigationRows> {
	const base = and(...conditions);
	const fullList = async (): Promise<NavigationRows> => ({
		rows: await db
			.select(NAV_COLUMNS)
			.from(messages)
			.where(base)
			.orderBy(desc(messages.createdAt), desc(messages.id)),
		hasNewer: false,
		hasOlder: false,
	});
	if (!around) return fullList();

	const [anchor] = await db
		.select({ id: messages.id, createdAt: messages.createdAt })
		.from(messages)
		.where(and(base, eq(messages.id, around)))
		.limit(1);
	if (!anchor) return fullList();

	const newer = or(
		gt(messages.createdAt, anchor.createdAt),
		and(eq(messages.createdAt, anchor.createdAt), gt(messages.id, anchor.id)),
	)!;
	const olderOrAnchor = or(
		lt(messages.createdAt, anchor.createdAt),
		and(eq(messages.createdAt, anchor.createdAt), lte(messages.id, anchor.id)),
	)!;
	const [newerRows, olderRows] = await Promise.all([
		db.select(NAV_COLUMNS).from(messages)
			.where(and(base, newer))
			.orderBy(asc(messages.createdAt), asc(messages.id))
			.limit(windowSize + 1),
		db.select(NAV_COLUMNS).from(messages)
			.where(and(base, olderOrAnchor))
			.orderBy(desc(messages.createdAt), desc(messages.id))
			.limit(windowSize + 2),
	]);
	const hasNewer = newerRows.length > windowSize;
	const hasOlder = olderRows.length > windowSize + 1;
	const nearerNewer = hasNewer ? newerRows.slice(0, windowSize) : newerRows;
	const nearerOlder = hasOlder ? olderRows.slice(0, windowSize + 1) : olderRows;
	// Newest-first: newer rows reversed, the anchor, then older rows.
	return {
		rows: [...nearerNewer.reverse(), ...nearerOlder],
		hasNewer,
		hasOlder,
	};
}

export const GET = appGate("app-email", getHandler);
