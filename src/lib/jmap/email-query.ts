import { aliasedTable, and, asc, desc, eq, exists, gt, gte, inArray, isNotNull, isNull, lt, ne, not, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { mailboxPromotionSettings, messageAttachments, messages } from "@/db/schema";
import { concatText, containsLike, escapeLike, insensitiveLike as like, matchEverything, matchNothing } from "@/db/sql";
import { KEYWORD_DRAFT, KEYWORD_FLAGGED, KEYWORD_PROMOTION, KEYWORD_SEEN } from "./constants";
import { invalidArguments, unsupportedFilter } from "./errors";
import { normalizeMessageId } from "@/lib/email/threading";
import { decodeMailboxRef, roleToStatus } from "./ids";
import type { Comparator, Filter, FilterCondition, MailboxRef } from "./types";

/** The SQL predicate for "is in this JMAP Mailbox". */
export function mailboxRefCondition(ref: MailboxRef): SQL {
	const base = eq(messages.mailboxId, ref.mailboxId);
	if (ref.kind === "account") return base;
	// isNotNull keeps the predicate false rather than NULL for unfiled rows, so a
	// negated folder condition (inMailboxOtherThan, NOT) still matches them.
	if (ref.kind === "folder") return and(base, isNotNull(messages.folderId), eq(messages.folderId, ref.folderId))!;
	const status = roleToStatus(ref.role);
	if (ref.role === "inbox") return and(base, eq(messages.status, status), isNull(messages.folderId))!;
	if (ref.role === "sent") return and(base, inArray(messages.status, ["sent", "queued", "failed"]), isNull(messages.folderId))!;
	return and(base, eq(messages.status, status), isNull(messages.folderId))!;
}

type MessagesTable = typeof messages;

/** Whether the row's mailbox has Promotions turned on. */
const promotionsOn = (table: MessagesTable) => exists(sql`(SELECT 1 FROM ${mailboxPromotionSettings} WHERE ${mailboxPromotionSettings.mailboxId} = ${table.mailboxId} AND ${mailboxPromotionSettings.mode} <> 'off')`);

export function keywordCondition(keyword: string, present: boolean, table: MessagesTable = messages): SQL {
	switch (keyword) {
		case KEYWORD_SEEN:
			return present ? or(eq(table.read, true), eq(table.direction, "outbound"))! : and(eq(table.read, false), eq(table.direction, "inbound"))!;
		case KEYWORD_FLAGGED:
			return eq(table.starred, present);
		case KEYWORD_DRAFT:
			return present ? eq(table.status, "draft") : ne(table.status, "draft");
		case KEYWORD_PROMOTION:
			// `primary` (a manual move to Inbox) counts as absent, like an unclassified row, and so does everything in a mailbox whose mode is off.
			return present ? and(eq(table.category, "promotions"), promotionsOn(table))! : or(isNull(table.category), ne(table.category, "promotions"), not(promotionsOn(table)))!;
		default:
			// Unknown keywords are never set, so "has" matches nothing and "not" matches all.
			return present ? matchNothing : matchEverything;
	}
}

const threadPeer = aliasedTable(messages, "thread_peer");

/** Whether another message of this one's thread (itself included) has, or lacks, the keyword. Other users' private drafts do not count: a reader must not learn they exist. */
function threadHasMessage(keyword: string, present: boolean, viewerId: string): SQL {
	return exists(
		sql`(SELECT 1 FROM ${messages} AS ${threadPeer} WHERE ${threadPeer.mailboxId} = ${messages.mailboxId} AND coalesce(${threadPeer.threadId}, ${threadPeer.id}) = coalesce(${messages.threadId}, ${messages.id}) AND (${threadPeer.userId} = ${viewerId} OR NOT ${threadPeer.privateDraft}) AND ${keywordCondition(keyword, present, threadPeer)})`,
	);
}

/**
 * RFC 8621 §4.4.1 `header`: `[name]` means the header is present, `[name, value]`
 * that its value equals that string. Only the headers Mailflare keeps as columns
 * can be matched, and Message-IDs compare without their angle brackets because
 * inbound rows store them with and outbound rows without.
 */
function headerCondition(header: string[]): SQL {
	if (!Array.isArray(header) || header.length < 1 || header.length > 2 || typeof header[0] !== "string" || (header.length === 2 && typeof header[1] !== "string")) {
		throw invalidArguments("header must be [name] or [name, value]");
	}
	const name = header[0].trim().toLowerCase();
	const value = header.length === 2 ? normalizeMessageId(header[1]) : null;
	switch (name) {
		case "message-id":
			if (header.length === 1) return isNotNull(messages.providerMessageId);
			return value ? inArray(messages.providerMessageId, [value, `<${value}>`]) : matchNothing;
		case "in-reply-to":
			if (header.length === 1) return isNotNull(messages.inReplyTo);
			return value ? inArray(messages.inReplyTo, [value, `<${value}>`]) : matchNothing;
		case "references":
			if (header.length === 1) return isNotNull(messages.references);
			// The column is the space-joined chain, so pad both sides to match whole ids only.
			return value ? like(concatText(' ', sql`coalesce(${messages.references}, '')`, ' '), `% ${escapeLike(value)} %`) : matchNothing;
		default:
			throw unsupportedFilter(`Cannot filter on the ${header[0]} header`);
	}
}

function conditionToSql(condition: FilterCondition, accessible: Set<string>, viewerId: string): SQL[] {
	const parts: SQL[] = [];
	for (const field of ["inMailbox", "before", "after", "hasKeyword", "notKeyword", "allInThreadHaveKeyword", "someInThreadHaveKeyword", "noneInThreadHaveKeyword", "text", "from", "to", "cc", "bcc", "subject", "body"] as const) {
		if (condition[field] !== undefined && typeof condition[field] !== "string") throw invalidArguments(`Filter condition ${field} must be a string`);
	}
	for (const field of ["minSize", "maxSize"] as const) {
		if (condition[field] !== undefined && typeof condition[field] !== "number") throw invalidArguments(`Filter condition ${field} must be a number`);
	}
	if (condition.hasAttachment !== undefined && typeof condition.hasAttachment !== "boolean") throw invalidArguments("Filter condition hasAttachment must be a boolean");
	if (condition.inMailbox !== undefined) {
		const ref = decodeMailboxRef(condition.inMailbox);
		if (!ref || !accessible.has(ref.mailboxId)) throw invalidArguments(`Unknown mailbox ${condition.inMailbox}`);
		parts.push(mailboxRefCondition(ref));
	}
	if (condition.inMailboxOtherThan !== undefined && !Array.isArray(condition.inMailboxOtherThan)) {
		throw invalidArguments("Filter condition inMailboxOtherThan must be an array of mailbox ids");
	}
	if (condition.inMailboxOtherThan) {
		for (const id of condition.inMailboxOtherThan) {
			// A non-string id cannot decode to a mailbox; without this check it
			// would be skipped like an unknown id and silently broaden the filter.
			if (typeof id !== "string") throw invalidArguments("Filter condition inMailboxOtherThan must be an array of mailbox ids");
			const ref = decodeMailboxRef(id);
			if (ref && accessible.has(ref.mailboxId)) parts.push(not(mailboxRefCondition(ref)));
		}
	}
	if (condition.before !== undefined && Number.isNaN(new Date(condition.before).getTime())) throw invalidArguments("Filter condition before must be a date");
	if (condition.after !== undefined && Number.isNaN(new Date(condition.after).getTime())) throw invalidArguments("Filter condition after must be a date");
	if (condition.before) parts.push(lt(messages.createdAt, new Date(condition.before)));
	if (condition.after) parts.push(gte(messages.createdAt, new Date(condition.after)));
	if (condition.hasKeyword) parts.push(keywordCondition(condition.hasKeyword, true));
	if (condition.notKeyword) parts.push(keywordCondition(condition.notKeyword, false));
	// RFC 8621 §4.4.1: the thread keyword conditions look at every message of the thread.
	if (condition.someInThreadHaveKeyword) parts.push(threadHasMessage(condition.someInThreadHaveKeyword, true, viewerId));
	if (condition.allInThreadHaveKeyword) parts.push(not(threadHasMessage(condition.allInThreadHaveKeyword, false, viewerId)));
	if (condition.noneInThreadHaveKeyword) parts.push(not(threadHasMessage(condition.noneInThreadHaveKeyword, true, viewerId)));
	if (condition.from) parts.push(containsLike(messages.fromAddr, condition.from));
	if (condition.to) parts.push(containsLike(messages.toAddr, condition.to));
	if (condition.cc) parts.push(containsLike(messages.ccAddr, condition.cc));
	if (condition.bcc) parts.push(containsLike(messages.bccAddr, condition.bcc));
	if (condition.subject) parts.push(containsLike(messages.subject, condition.subject));
	if (condition.body) parts.push(or(containsLike(messages.textBody, condition.body), containsLike(messages.htmlBody, condition.body))!);
	if (condition.text) {
		const pattern = `%${escapeLike(condition.text)}%`;
		parts.push(
			or(
				like(messages.subject, pattern),
				like(messages.fromAddr, pattern),
				like(messages.toAddr, pattern),
				like(messages.ccAddr, pattern),
				like(messages.textBody, pattern),
				like(messages.snippet, pattern),
			)!,
		);
	}
	if (condition.header) parts.push(headerCondition(condition.header));
	if (condition.hasAttachment !== undefined) {
		const hasOne = exists(
			sql`(SELECT 1 FROM ${messageAttachments} WHERE ${messageAttachments.messageId} = ${messages.id} AND ${messageAttachments.disposition} = 'attachment')`,
		);
		parts.push(condition.hasAttachment ? hasOne : not(hasOne));
	}
	if (condition.minSize !== undefined) parts.push(gte(sql`length(coalesce(${messages.textBody}, '')) + length(coalesce(${messages.htmlBody}, ''))`, condition.minSize));
	if (condition.maxSize !== undefined) parts.push(lt(sql`length(coalesce(${messages.textBody}, '')) + length(coalesce(${messages.htmlBody}, ''))`, condition.maxSize));
	return parts;
}

/** FilterOperator trees become nested AND/OR/NOT; a bare condition is an AND of its fields. */
export function filterToSql(filter: Filter | null | undefined, accessible: Set<string>, viewerId: string): SQL | undefined {
	if (filter === null || filter === undefined) return undefined;
	if (typeof filter !== "object") throw invalidArguments("filter must be a condition or an operator object");
	if ("operator" in filter) {
		if (filter.conditions != null && !Array.isArray(filter.conditions)) {
			throw invalidArguments("Filter operator conditions must be an array");
		}
		// An empty condition (`{}`) matches every email, so it stays a child instead of being dropped (RFC 8621 4.4.1).
		const children = (filter.conditions ?? []).map((child) => filterToSql(child, accessible, viewerId) ?? matchEverything);
		if (children.length === 0) return undefined;
		if (filter.operator === "AND") return and(...children);
		if (filter.operator === "OR") return or(...children);
		// RFC 8620 §5.5: NOT matches when none of its conditions match.
		if (filter.operator === "NOT") return not(or(...children)!);
		throw invalidArguments(`Unknown operator ${JSON.stringify(filter.operator)}`);
	}
	const parts = conditionToSql(filter, accessible, viewerId);
	return parts.length ? and(...parts) : undefined;
}

export function sortToSql(sort: Comparator[] | null | undefined): SQL[] {
	if (sort !== null && sort !== undefined && !Array.isArray(sort)) throw invalidArguments("sort must be an array of comparators");
	const comparators = sort && sort.length ? sort : [{ property: "receivedAt", isAscending: false }];
	return comparators.map((item) => {
		if (!item || typeof item !== "object") throw invalidArguments("sort comparators must be objects");
		// A non-string property would coerce inside the error text below.
		if (typeof item.property !== "string") throw invalidArguments("sort comparators need a string property");
		// RFC 8620 §5.5: isAscending defaults to true when omitted.
		const direction = item.isAscending === false ? desc : asc;
		switch (item.property) {
			case "receivedAt":
			case "sentAt":
				return direction(messages.createdAt);
			case "subject":
				return direction(messages.subject);
			case "from":
				return direction(messages.fromAddr);
			case "to":
				return direction(messages.toAddr);
			case "size":
				return direction(sql`length(coalesce(${messages.textBody}, '')) + length(coalesce(${messages.htmlBody}, ''))`);
			case "hasKeyword":
			case "allInThreadHaveKeyword":
			case "someInThreadHaveKeyword": {
				const keyword = (item as Comparator & { keyword?: string }).keyword ?? KEYWORD_SEEN;
				return direction(keyword === KEYWORD_FLAGGED ? messages.starred : messages.read);
			}
			default:
				throw invalidArguments(`Cannot sort by ${item.property}`);
		}
	});
}

/**
 * The id breaks ties, so OFFSET pages are stable on databases (PostgreSQL) that return equal rows in any
 * order. It runs in the direction of the last comparator: the page indexes end in `created_at DESC, id DESC`,
 * so "newest first" then comes straight off the index. With the id ascending SQLite sorts each run of equal
 * timestamps itself and reads every row of the page twice, which D1 bills.
 */
export function tieBreakToSql(sort: Comparator[] | null | undefined): SQL {
	const last = sort && sort.length ? sort[sort.length - 1] : { isAscending: false };
	return last.isAscending === false ? desc(messages.id) : asc(messages.id);
}

export { gt };
