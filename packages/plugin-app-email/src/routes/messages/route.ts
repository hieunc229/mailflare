import { NextResponse } from "next/server";
import { eq, desc, and, or, count, isNull, isNotNull, inArray, lte, gt, notInArray, ne, sql, sum } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { getCurrentUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { messageAttachments, messages, outboundJobs } from "@mailflare/plugin-sdk/host/db/schema";
import { isInviteAttachment } from "@mailflare/plugin-sdk/host/lib/calendar/invite-attachment";
import { getContactDisplayNameMap } from "@mailflare/plugin-sdk/host/lib/contacts/service";
import { getPartyDisplayName } from "@mailflare/plugin-sdk/host/lib/contacts/utils";
import { getFirstEmailAddressEntry, normalizeEmailAddress } from "@mailflare/plugin-sdk/host/lib/email/address";
import { getMailboxAccessLevel, hasMailboxPermission, listAccessibleMailboxes } from "@mailflare/plugin-sdk/host/lib/mailboxes/access";
import { tracksAccountIdentity } from "@mailflare/plugin-sdk/host/lib/profile/identity-utils";
import { buildSearchConditions } from "@mailflare/plugin-sdk/host/lib/search/conditions";
import { getRequestTimeZone } from "@mailflare/plugin-sdk/host/lib/time/utils";
import { scheduledMessageCondition } from "@mailflare/plugin-sdk/host/lib/email/scheduled";
import { selectInBatches } from "@mailflare/plugin-sdk/host/lib/db-params";
import { getMessageListColumns, loadConversationPage } from "./utils";
import type { ListMessage } from "./types";
import { decorateMessageList } from "@mailflare/plugin-sdk/host/lib/plugins/host";
import { summarizeNotesForRows } from "@mailflare/plugin-sdk/host/lib/notes/service";
import { hasLabelId } from "@mailflare/plugin-sdk/host/lib/labels/conditions";
import { labelsForRows } from "@mailflare/plugin-sdk/host/lib/labels/service";
import { isMissingTableError } from "@mailflare/plugin-sdk/host/lib/database-errors";
import { parseLimit, parseOffset } from "@mailflare/plugin-sdk/host/lib/api/query-params";
import { draftsVisibleTo } from "@mailflare/plugin-sdk/host/lib/email/draft-access";
import { categoryScopeCondition } from "@mailflare/plugin-sdk/host/lib/promotions/settings";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

async function getHandler(request: Request) {
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) {
		return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
	}

	const url = new URL(request.url);
	const direction = url.searchParams.get("direction");
	const mailboxId = url.searchParams.get("mailboxId");
	const folderId = url.searchParams.get("folderId");
	const labelId = url.searchParams.get("labelId");
	const status = url.searchParams.get("status");
	const query = url.searchParams.get("q")?.trim();
	const title = url.searchParams.get("title")?.trim();
	const read = url.searchParams.get("read");
	const starred = url.searchParams.get("starred");
	const category = url.searchParams.get("category");
	const snoozed = url.searchParams.get("snoozed");
	const scheduled = url.searchParams.get("scheduled");
	const limit = parseLimit(url.searchParams.get("limit"), 50, 100);
	const offset = parseOffset(url.searchParams.get("offset"));
	// Conversation view: one row per thread, represented by its newest message
	// that matches the filter. Drafts are never grouped.
	const groupByThread = url.searchParams.get("group") === "thread" && status !== "draft";

	if (category && (category !== "promotions" || status !== "received" || folderId)) {
		return NextResponse.json({ error: "category=promotions needs status=received and no folderId" }, { status: 400 });
	}

	const db = getDb(env);
	const accessibleMailboxes = await listAccessibleMailboxes(db, user);
	const accessibleMailboxIds = accessibleMailboxes.map((mailbox) => mailbox.id);
	const conditions: SQL[] = [];
	if (mailboxId) {
		const mailbox = accessibleMailboxes.find((mailbox) => mailbox.id === mailboxId);
		// Reuse this request's authorization; retain the fallback for mailboxes
		// omitted by the list's domain join (for example, legacy orphaned rows).
		const canRead = mailbox
			? hasMailboxPermission(mailbox.permission, "read_only")
			: (await getMailboxAccessLevel(db, user, mailboxId))?.canRead;
		if (!canRead) {
			return NextResponse.json({ error: "Mailbox not found" }, { status: 404 });
		}
		conditions.push(eq(messages.mailboxId, mailboxId));
	} else if (accessibleMailboxIds.length > 0) {
		conditions.push(inArray(messages.mailboxId, accessibleMailboxIds));
	} else {
		conditions.push(eq(messages.userId, user.id));
	}
	// Another user's unsent drafts are never listed, even in a shared mailbox.
	conditions.push(draftsVisibleTo(user.id));
	if (direction === "inbound" || direction === "outbound") {
		conditions.push(eq(messages.direction, direction));
	}
	if (folderId) {
		conditions.push(eq(messages.folderId, folderId));
	}
	if (labelId) {
		conditions.push(hasLabelId(labelId));
	}
	if (status) {
		conditions.push(eq(messages.status, status));
	}
	// Composer templates are stored as messages but never listed.
	if (status !== "template") {
		conditions.push(ne(messages.status, "template"));
	}
	if (status === "received" && !folderId) {
		conditions.push(isNull(messages.folderId));
		conditions.push(or(isNull(messages.snoozedUntil), lte(messages.snoozedUntil, new Date()))!);
		// Promotions is its own view, only for mailboxes that turned it on; the Inbox hides what `separate` mailboxes moved there.
		const hidden = await categoryScopeCondition(db, mailboxId ? [mailboxId] : accessibleMailboxIds, category ? "promotions" : "inbox");
		if (hidden) conditions.push(hidden);
	}
	if (starred === "true") {
		conditions.push(eq(messages.starred, true));
		// Starred spans folders, but not what was thrown out.
		conditions.push(notInArray(messages.status, ["trash", "spam"]));
	}
	if (snoozed === "true") {
		conditions.push(eq(messages.status, "received"));
		conditions.push(isNull(messages.folderId));
		conditions.push(gt(messages.snoozedUntil, new Date()));
	}
	if (scheduled === "true") {
		conditions.push(scheduledMessageCondition(db));
	}
	if (read === "read") {
		conditions.push(eq(messages.read, true));
	}
	if (read === "unread") {
		conditions.push(eq(messages.read, false));
	}
	if (query || title) {
		// Operators (from:, has:attachment, before:) and free text go through the
		// full-text index; `title` is the legacy subject filter and is folded in.
		conditions.push(...buildSearchConditions(title ? `${query ?? ""} subject:"${title}"` : query ?? "", getRequestTimeZone(request, user.timeZone)));
	}
	const where = and(...conditions);
	// Messages that were never threaded (older rows, drafts) stand alone.
	const threadKey = sql<string>`coalesce(${messages.threadId}, ${messages.id})`;

	// The list renders `snippet`. Bodies stay on the thread endpoint.
	const messageListColumns = getMessageListColumns();

	let total = 0;
	const emptyPage = () => NextResponse.json({ messages: [], total: 0, messageTotal: 0, limit, offset, grouped: groupByThread });
	// Messages behind those rows; differs from `total` when rows are conversations.
	let messageTotal = 0;
	let rows: ListMessage[];
	// Which stored messages each visible row stands for, so acting on a
	// conversation row acts on the whole conversation within this folder.
	const threadMessageIds = new Map<string, string[]>();
	// Unread messages per conversation within this folder; the row's unread state
	// has to match what marking it read will actually change.
	const scopedThreadCounts = new Map<string, { total: number; unread: number }>();
	try {
	if (groupByThread) {
		const page = await loadConversationPage({ db, where, offset, limit });
		total = page.total;
		messageTotal = page.messageTotal;
		// Members are found from the page's ids, so they do not wait for the rows.
		const [pageRows, members] = await Promise.all([
			selectInBatches(page.ids, (batch) => db.select(messageListColumns).from(messages).where(and(where, inArray(messages.id, batch)))),
			selectInBatches(page.ids, (batch) => db
				.select({ id: messages.id, key: threadKey, read: messages.read })
				.from(messages)
				.where(and(where, inArray(threadKey, db.select({ key: threadKey }).from(messages).where(inArray(messages.id, batch)))))),
		]);
		const rowById = new Map(pageRows.map((row) => [row.id, row]));
		rows = page.ids.map((id) => rowById.get(id)).filter((row): row is ListMessage => !!row);
		for (const member of members) {
			const list = threadMessageIds.get(member.key) ?? [];
			list.push(member.id);
			threadMessageIds.set(member.key, list);
			const counts = scopedThreadCounts.get(member.key) ?? { total: 0, unread: 0 };
			counts.total += 1;
			if (!member.read) counts.unread += 1;
			scopedThreadCounts.set(member.key, counts);
		}
	} else {
		const [totals, pageRows] = await Promise.all([
			db.select({ total: count() }).from(messages).where(where),
			db
				.select(messageListColumns)
				.from(messages)
				.where(where)
				.orderBy(desc(messages.createdAt))
				.limit(limit)
				.offset(offset),
		]);
		total = totals[0]?.total ?? 0;
		messageTotal = total;
		rows = pageRows;
	}
	} catch (error) {
		if (labelId && isMissingTableError(error)) return emptyPage();
		throw error;
	}
	// Conversation sizes for the rows on this page, so the list can show "(3)"
	// next to a subject the way threaded clients do.
	const threadIds = Array.from(new Set(rows.map((row) => row.threadId).filter((id): id is string => !!id)));
	const scope = mailboxId
		? eq(messages.mailboxId, mailboxId)
		: accessibleMailboxIds.length > 0
			? inArray(messages.mailboxId, accessibleMailboxIds)
			: eq(messages.userId, user.id);
	// These enrichments depend only on the selected page, not on each other.
	const [countRows, jobs, decorations, rowLabels, noteSummaries, contactMaps, attachmentRows] = await Promise.all([
		threadIds.length > 0
			? selectInBatches(threadIds, (batch) => db
				.select({
					threadId: messages.threadId,
					total: count(),
					unread: sum(sql`case when ${messages.read} then 0 else 1 end`),
				})
				.from(messages)
				.where(and(scope, inArray(messages.threadId, batch), isNotNull(messages.threadId), notInArray(messages.status, ["draft", "trash"]), draftsVisibleTo(user.id)))
				.groupBy(messages.threadId))
			: [],
		scheduled === "true" && rows.length > 0
			? selectInBatches(rows.map((row) => row.id), (batch) => db
				.select({ messageId: outboundJobs.messageId, scheduledAt: outboundJobs.scheduledAt })
				.from(outboundJobs)
				.where(and(inArray(outboundJobs.messageId, batch), eq(outboundJobs.status, "queued"), isNotNull(outboundJobs.scheduledAt))))
			: [],
		decorateMessageList(env, { userId: user.id, messages: rows.map((row) => ({ id: row.id, direction: row.direction })) }),
		labelsForRows(db, rows),
		// Optional: a database without the notes migration has no notes to show.
		summarizeNotesForRows(db, rows).catch((error) => {
			if (isMissingTableError(error)) return new Map<string, { count: number; preview: string }>();
			throw error;
		}),
		Promise.all(
			Array.from(new Set(rows.map((message) => message.userId))).map(async (userId) => [
				userId,
				await getContactDisplayNameMap(
					env,
					userId,
					rows
						.filter((message) => message.userId === userId)
						.flatMap((message) => [message.fromAddr, getFirstEmailAddressEntry(message.toAddr)]),
				),
			] as const),
		),
		// A conversation row shows the invitation of any message it stands for.
		selectInBatches(rows.flatMap((row) => threadMessageIds.get(row.threadId ?? row.id) ?? [row.id]), (batch) => db
			.select({ messageId: messageAttachments.messageId, type: messageAttachments.contentType, filename: messageAttachments.filename })
			.from(messageAttachments)
			.where(inArray(messageAttachments.messageId, batch))),
	]);
	const inviteMessageIds = new Set(attachmentRows.filter(isInviteAttachment).map((row) => row.messageId));
	const threadCounts = new Map<string, { total: number; unread: number }>();
	for (const row of countRows) {
		if (row.threadId) threadCounts.set(row.threadId, { total: row.total, unread: Number(row.unread ?? 0) });
	}
	const scheduledAtByMessageId = new Map<string, string>();
	for (const job of jobs) {
		if (job.messageId && job.scheduledAt) scheduledAtByMessageId.set(job.messageId, job.scheduledAt.toISOString());
	}
	const mailboxNameMap = new Map(
		accessibleMailboxes.map((mailbox) => [
			mailbox.id,
			mailbox.userId === user.id && tracksAccountIdentity(mailbox, user.email)
				? user.name
				: mailbox.displayName ?? mailbox.localPart,
		]),
	);
	const contactMapsByUserId = new Map(contactMaps);
	// `Message.textBody`/`htmlBody` are optional on the wire type and the
	// reading pane loads them from /api/messages/[id]/thread, so they are
	// neither selected nor sent here.
	const enrichedRows = rows.map(({ rawR2Key: _rawR2Key, ...message }) => {
		const threadStats = message.threadId ? threadCounts.get(message.threadId) : undefined;
		const folderUnread = scopedThreadCounts.get(message.threadId ?? message.id)?.unread;
		const contactMap = contactMapsByUserId.get(message.userId);
		const accountName = message.mailboxId ? mailboxNameMap.get(message.mailboxId) : null;
		const firstTo = getFirstEmailAddressEntry(message.toAddr);
		return {
			...message,
			snippet: message.snippet,
			...(scheduledAtByMessageId.has(message.id) ? { scheduledAt: scheduledAtByMessageId.get(message.id) } : {}),
			...((threadMessageIds.get(message.threadId ?? message.id) ?? [message.id]).some((id) => inviteMessageIds.has(id)) ? { hasInvite: true } : {}),
			...(decorations.has(message.id) ? { plugins: decorations.get(message.id) } : {}),
			...(noteSummaries.has(message.id) ? { noteCount: noteSummaries.get(message.id)!.count, notePreview: noteSummaries.get(message.id)!.preview } : {}),
			...(rowLabels.has(message.id) ? { labels: rowLabels.get(message.id) } : {}),
			fromContactName:
				(message.direction === "outbound" ? accountName : null) ??
				getPartyDisplayName(message.fromAddr, contactMap?.get(normalizeEmailAddress(message.fromAddr))),
			toContactName: getPartyDisplayName(firstTo, contactMap?.get(normalizeEmailAddress(firstTo))),
			threadCount: threadStats?.total || 1,
			threadUnread: (groupByThread ? folderUnread : threadStats?.unread) || 0,
			...(groupByThread
				? { threadMessageIds: threadMessageIds.get(message.threadId ?? message.id) ?? [message.id] }
				: {}),
		};
	});

	return NextResponse.json({ messages: enrichedRows, total, messageTotal, limit, offset, grouped: groupByThread });
}

export const GET = appGate("app-email", getHandler);
