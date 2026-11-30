import { and, asc, count, countDistinct, desc, eq, inArray, sql } from "drizzle-orm";
import { emailChangesSince, threadChangesSince } from "./changes";
import { folders, messages } from "@/db/schema";
import { DRAFT_FILTER_PARAMS, draftsVisibleTo, isOthersDraft, logMessageHidden, privateDraftForStatus } from "@/lib/email/draft-access";
import { newId } from "@/lib/ids";
import { buildSnippet, parseRawMime } from "@/lib/email/parse";
import { getAuthorizedSenderAddress } from "@/lib/email/sender";
import { formatEmailAddress, joinEmailAddressList } from "@/lib/email/address";
import { resolveThreadId } from "@/lib/email/threading";
import { storeMessageAttachments } from "@/lib/email/attachments";
import { deleteMessageWithObjects } from "@/lib/email/message-cleanup";
import { LIMITS, KEYWORD_FLAGGED, KEYWORD_SEEN } from "./constants";
import { JmapError, invalidArguments } from "./errors";
import { numberArg, safeIdKeys, stringArrayArg } from "./args";
import { decodeBlobId, decodeMailboxRef, roleToStatus } from "./ids";
import { buildEmailObject, loadAttachmentsByMessage, resolveHeaderProperty } from "./email-objects";
import { importFlags, parseReceivedAt, resolveDraftsMailbox } from "./email-import-utils";
import { filterToSql, mailboxRefCondition, sortToSql, tieBreakToSql } from "./email-query";
import { getEmailState } from "./state";
import { cachedForState } from "./state-cache";
import { loadPromotionModes } from "@/lib/promotions/settings";
import { listAccessibleMailboxIdSet, listJmapMailboxes } from "./access";
import { deleteUpload, readUpload, storeRawDraftMime } from "./blobs";
import type { Comparator, EmailAddressObject, Filter, JmapContext, JmapMethodHandler, JmapSetError, MailboxRef } from "./types";
import type { AttachmentContent } from "@/lib/email/attachment-types";

type MessageRow = typeof messages.$inferSelect;

/** The columns a draft row is made of, shared by `Email/set` create and `Email/import`. */
type DraftRow = {
	mailboxId: string;
	fromAddr: string;
	toAddr: string;
	ccAddr: string | null;
	bccAddr: string | null;
	subject: string | null;
	textBody: string | null;
	htmlBody: string | null;
	inReplyTo: string | null;
	references: string | null;
	read?: boolean;
	starred?: boolean;
	threadId?: string | null;
	providerMessageId?: string | null;
	rawR2Key?: string | null;
	createdAt?: Date;
};

/** Insert a draft and return its id. Drafts are outbound mail that has not been sent. */
async function insertDraft(ctx: JmapContext, row: DraftRow): Promise<string> {
	const id = newId("msg");
	await ctx.db.insert(messages).values({
		id,
		userId: ctx.auth.userId,
		mailboxId: row.mailboxId,
		direction: "outbound",
		fromAddr: row.fromAddr,
		toAddr: row.toAddr,
		ccAddr: row.ccAddr,
		bccAddr: row.bccAddr,
		subject: row.subject,
		snippet: buildSnippet(row.textBody, row.htmlBody),
		textBody: row.textBody,
		htmlBody: row.htmlBody,
		status: "draft",
		privateDraft: true,
		read: row.read ?? true,
		starred: row.starred ?? false,
		inReplyTo: row.inReplyTo,
		references: row.references,
		threadId: row.threadId ?? null,
		providerMessageId: row.providerMessageId ?? null,
		rawR2Key: row.rawR2Key ?? null,
		...(row.createdAt ? { createdAt: row.createdAt } : {}),
	});
	return id;
}

async function scope(ctx: JmapContext) {
	const ids = Array.from(await listAccessibleMailboxIdSet(ctx));
	const mailboxScope = ids.length ? inArray(messages.mailboxId, ids) : ctx.auth.mailboxIds ? sql`1 = 0` : eq(messages.userId, ctx.auth.userId);
	// Other users' drafts in a shared mailbox are private, as over REST.
	return { ids, condition: and(mailboxScope, draftsVisibleTo(ctx.auth.userId))! };
}

/** D1 caps bound parameters per query at 100, and the id list is all `loadMessages` binds. */
const LOAD_MESSAGES_BATCH = 100;

/**
 * The rows for `ids` that the account may read.
 *
 * Rows are fetched by primary key alone and the scope (accessible mailbox, drafts private to their
 * author) is applied to what comes back. With the scope in the WHERE clause, SQLite without statistics
 * prefers the `mailbox_id` index and walks the whole mailbox to return a handful of rows, which on D1
 * is billed per row read.
 */
export async function loadMessages(ctx: JmapContext, ids: string[]): Promise<MessageRow[]> {
	if (ids.length === 0) return [];
	const accessible = await listAccessibleMailboxIdSet(ctx);
	// The same rule as `scope()`: a key limited to mailboxes it no longer reaches sees nothing.
	const inScope = (row: MessageRow) => (accessible.size ? !!row.mailboxId && accessible.has(row.mailboxId) : !ctx.auth.mailboxIds && row.userId === ctx.auth.userId);
	// Callers key rows by id, so dedupe first: an id split over two batches would otherwise return its row twice.
	const unique = [...new Set(ids)];
	const rows: MessageRow[] = [];
	for (let offset = 0; offset < unique.length; offset += LOAD_MESSAGES_BATCH) {
		const found = await ctx.db.select().from(messages).where(inArray(messages.id, unique.slice(offset, offset + LOAD_MESSAGES_BATCH)));
		// Other users' drafts in a shared mailbox are private, as over REST.
		for (const row of found) if (inScope(row) && !isOthersDraft(row, ctx.auth.userId)) rows.push(row);
	}
	return rows;
}

type Row = typeof messages.$inferSelect;

/** Modes of the mailboxes that hold a promotion among `rows`, for the `$promotion` keyword; no query when there is none. */
async function promotionModesOf(ctx: JmapContext, rows: Row[]) {
	const ids = [...new Set(rows.filter((row) => row.category === "promotions" && row.mailboxId).map((row) => row.mailboxId!))];
	return ids.length ? loadPromotionModes(ctx.db, ids) : undefined;
}

export const emailGet: JmapMethodHandler = async (ctx, args) => {
	const ids = stringArrayArg(args.ids, "ids");
	if (!ids) throw new JmapError("requestTooLarge", "Email/get needs an explicit list of ids");
	if (ids.length > LIMITS.maxObjectsInGet) throw new JmapError("requestTooLarge");
	const properties = stringArrayArg(args.properties, "properties");
	const fetchBodies = !!(args.fetchTextBodyValues || args.fetchHTMLBodyValues || args.fetchAllBodyValues);
	const maxBodyValueBytes = numberArg(args.maxBodyValueBytes ?? 0);

	const rows = await loadMessages(ctx, ids);
	const attachments = await loadAttachmentsByMessage(ctx, rows.map((row) => row.id));
	const promotionModes = await promotionModesOf(ctx, rows);
	const found = new Set<string>();
	const list = rows.map((row) => {
		found.add(row.id);
		const full = buildEmailObject(row, attachments.get(row.id) ?? [], { fetchBodies, maxBodyValueBytes, promotionModes });
		if (!properties) return full;
		const picked: Record<string, unknown> = { id: row.id };
		for (const key of properties) {
			if (key.startsWith("header:")) picked[key] = resolveHeaderProperty(row, key);
			else if (key in full) picked[key] = (full as Record<string, unknown>)[key];
		}
		return picked;
	});
	return { accountId: ctx.accountId, state: await getEmailState(ctx), list, notFound: ids.filter((id) => !found.has(id)) };
};

/** Whether an Email/query answer depends on `messages` alone, and so only changes when the state does. */
function cacheableQuery(args: Record<string, unknown>): boolean {
	return !JSON.stringify(args.filter ?? null).includes('"hasAttachment"');
}

/** How many ordered ids Email/query loads when it has to resolve an anchor or collapse threads. */
const MATERIALISED_QUERY_LIMIT = 10_000;

export const emailQuery: JmapMethodHandler = async (ctx, args) => {
	const { ids: accessibleIds, condition } = await scope(ctx);
	const filter = filterToSql(args.filter as Filter | null | undefined, new Set(accessibleIds), ctx.auth.userId);
	const where = filter ? and(condition, filter) : condition;
	const sort = args.sort as Comparator[] | null | undefined;
	const order = [...sortToSql(sort), tieBreakToSql(sort)];
	const collapse = !!args.collapseThreads;
	const limit = Math.min(Math.max(numberArg(args.limit ?? LIMITS.maxQueryLimit), 0), LIMITS.maxQueryLimit);
	let position = numberArg(args.position ?? 0);

	const threadKey = sql<string>`coalesce(${messages.threadId}, ${messages.id})`;
	// The answer follows from the stored messages alone, so it is kept for as long as the state stands still
	// (state-cache.ts). `hasAttachment` reads another table, whose rows arrive after the message's own change.
	const cacheKey = cacheableQuery(args) ? JSON.stringify([args.filter ?? null, args.sort ?? null, collapse]) : null;
	const cached = <T>(part: string, load: () => Promise<T>) => (cacheKey ? cachedForState(ctx, `email-query\n${part}\n${cacheKey}`, load) : load());
	const countTotal = () =>
		cached("total", async () => {
			const [row] = await ctx.db.select({ n: collapse ? countDistinct(threadKey) : count() }).from(messages).where(where);
			return Number(row?.n ?? 0);
		});

	let page: string[];
	let total: number | undefined;
	if (!args.anchor && !collapse) {
		// Plain paging is done in SQL, so neither the page nor the total is bounded.
		if (args.calculateTotal || position < 0) total = await countTotal();
		if (position < 0) position = Math.max(total! + position, 0);
		const offset = position;
		page = await cached(`page:${offset}:${limit}`, async () => {
			const rows = await ctx.db.select({ id: messages.id }).from(messages).where(where).orderBy(...order).limit(limit).offset(offset);
			return rows.map((row) => row.id);
		});
	} else {
		// Anchors and collapsed threads are resolved by materialising the ordered
		// id list up to a bound; positions past it are not reachable this way.
		const allRows = await ctx.db
			.select({ id: messages.id, thread: threadKey })
			.from(messages)
			.where(where)
			.orderBy(...order)
			.limit(MATERIALISED_QUERY_LIMIT);
		let ordered = allRows.map((row) => row.id);
		if (collapse) {
			const seen = new Set<string>();
			ordered = allRows.filter((row) => (seen.has(row.thread) ? false : (seen.add(row.thread), true))).map((row) => row.id);
		}
		if (args.anchor) {
			if (typeof args.anchor !== "string") throw invalidArguments("anchor must be a message id");
			const index = ordered.indexOf(args.anchor);
			if (index < 0) return { type: "anchorNotFound" };
			// An offset that reaches before the first result clamps to 0 (RFC 8620 §5.5).
			position = Math.max(index + numberArg(args.anchorOffset ?? 0), 0);
		} else if (position < 0) position = Math.max(ordered.length + position, 0);
		page = ordered.slice(position, position + limit);
		if (args.calculateTotal) total = allRows.length < MATERIALISED_QUERY_LIMIT ? ordered.length : await countTotal();
	}

	return {
		accountId: ctx.accountId,
		queryState: await getEmailState(ctx),
		canCalculateChanges: false,
		position,
		ids: page,
		...(total !== undefined ? { total } : {}),
	};
};

export const emailChanges: JmapMethodHandler = async (ctx, args) => emailChangesSince(ctx, args);

export const emailQueryChanges: JmapMethodHandler = async () => {
	return { type: "cannotCalculateChanges" };
};

/** RFC 6901 unescape: ~1 -> /, then ~0 -> ~ (order matters for ~01 -> ~1 round-trip). */
function unescapeJsonPointer(token: string): string {
	return token.replace(/~1/g, "/").replace(/~0/g, "~");
}

/** Where a patched `mailboxIds` puts the message: exactly one JMAP mailbox is supported. */
function targetFromMailboxIds(row: MessageRow, patch: Record<string, unknown>, accessible: Set<string>): { status?: string; folderId?: string | null } | { error: Record<string, unknown> } | null {
	let ids: string[] | null = null;
	if (patch.mailboxIds && typeof patch.mailboxIds === "object") {
		ids = Object.entries(patch.mailboxIds as Record<string, boolean>).filter(([, on]) => on).map(([id]) => id);
	} else {
		const current = new Set(Object.keys(buildEmailObject(row, [], { fetchBodies: false, maxBodyValueBytes: 0 }).mailboxIds));
		let touched = false;
		for (const [key, value] of Object.entries(patch)) {
			if (!key.startsWith("mailboxIds/")) continue;
			touched = true;
			const id = unescapeJsonPointer(key.slice("mailboxIds/".length));
			if (value) current.add(id);
			else current.delete(id);
		}
		if (touched) ids = Array.from(current);
	}
	if (!ids) return null;
	if (ids.length !== 1) return { error: { type: "invalidProperties", properties: ["mailboxIds"], description: "A message belongs to exactly one mailbox" } };
	const ref: MailboxRef | null = decodeMailboxRef(ids[0]);
	if (!ref || !accessible.has(ref.mailboxId)) return { error: { type: "invalidProperties", properties: ["mailboxIds"], description: "Unknown mailbox" } };
	if (ref.mailboxId !== row.mailboxId) return { error: { type: "invalidProperties", properties: ["mailboxIds"], description: "Messages cannot move between accounts' mailboxes" } };
	if (ref.kind === "account") return { error: { type: "invalidProperties", properties: ["mailboxIds"], description: "Choose a folder or system mailbox" } };
	// A folder move is not a send: a private draft keeps a non-sent status so privateDraftForStatus leaves it private.
	if (ref.kind === "folder") return { status: row.direction === "outbound" && row.status !== "draft" && !row.privateDraft ? "sent" : "received", folderId: ref.folderId };
	if (ref.role === "sent" && row.direction === "inbound") return { error: { type: "invalidProperties", properties: ["mailboxIds"], description: "Received mail cannot be moved to Sent" } };
	return { status: roleToStatus(ref.role), folderId: null };
}

/** Only $seen and $flagged are writable; $promotion and any other keyword in a patch are ignored. */
export function keywordsFromPatch(patch: Record<string, unknown>): { read?: boolean; starred?: boolean } {
	const result: { read?: boolean; starred?: boolean } = {};
	const apply = (keyword: string, value: unknown) => {
		if (keyword === KEYWORD_SEEN) result.read = !!value;
		if (keyword === KEYWORD_FLAGGED) result.starred = !!value;
	};
	if (patch.keywords && typeof patch.keywords === "object") {
		const map = patch.keywords as Record<string, boolean>;
		result.read = !!map[KEYWORD_SEEN];
		result.starred = !!map[KEYWORD_FLAGGED];
	}
	for (const [key, value] of Object.entries(patch)) {
		if (key.startsWith("keywords/")) apply(unescapeJsonPointer(key.slice("keywords/".length)), value);
	}
	return result;
}

/** Drafts are the only thing a client creates; everything else is a flag or a move. */
async function createDraft(ctx: JmapContext, value: Record<string, unknown>, accessible: Set<string>) {
	if (value.attachments !== undefined && value.attachments !== null && !Array.isArray(value.attachments)) {
		return { error: { type: "invalidProperties", properties: ["attachments"], description: "attachments must be an array" } };
	}
	// Recipient and reference fields feed string coercion or the insert
	// directly; a malformed item must fail the record, not the whole call.
	// `name` is String|null per RFC 8621 §4.1.2.3 — the formatter handles null.
	const badAddress = (["to", "cc", "bcc"] as const).find(
		(field) =>
			Array.isArray(value[field]) &&
			(value[field] as unknown[]).some(
				(item) => !item || typeof item !== "object" || typeof (item as Record<string, unknown>).email !== "string" || ((item as Record<string, unknown>).name != null && typeof (item as Record<string, unknown>).name !== "string"),
			),
	);
	if (badAddress) return { error: { type: "invalidProperties", properties: [badAddress] } };
	if (Array.isArray(value.references) && value.references.some((item) => typeof item !== "string")) {
		return { error: { type: "invalidProperties", properties: ["references"] } };
	}
	if (Array.isArray(value.inReplyTo) && value.inReplyTo.length > 0 && typeof value.inReplyTo[0] !== "string") {
		return { error: { type: "invalidProperties", properties: ["inReplyTo"] } };
	}
	const target = resolveDraftsMailbox(value.mailboxIds, accessible);
	if ("error" in target) return target;
	const from = (value.from as EmailAddressObject[] | undefined)?.[0]?.email;
	if (!from) return { error: { type: "invalidProperties", properties: ["from"] } };
	let sender: { fromAddr: string; mailboxId: string };
	try {
		sender = await getAuthorizedSenderAddress(ctx.env, { userId: ctx.auth.userId, from, mailboxId: target.mailboxId });
	} catch (error) {
		return { error: { type: "forbidden", description: error instanceof Error ? error.message : "Cannot send from that address" } };
	}
	const addressList = (list: unknown) =>
		Array.isArray(list) ? joinEmailAddressList((list as EmailAddressObject[]).map((item) => formatEmailAddress(item.email, item.name))) : "";
	const bodyValues = (value.bodyValues ?? {}) as Record<string, { value: string }>;
	const partText = (parts: unknown) => {
		const partId = Array.isArray(parts) && parts[0] && typeof parts[0] === "object" ? (parts[0] as Record<string, unknown>).partId : null;
		const body = typeof partId === "string" ? bodyValues[partId]?.value : null;
		return typeof body === "string" ? body : "";
	};
	const text = partText(value.textBody);
	const html = partText(value.htmlBody);
	const references = Array.isArray(value.references) ? (value.references as string[]).join(" ") : null;

	const id = await insertDraft(ctx, {
		mailboxId: sender.mailboxId,
		fromAddr: sender.fromAddr,
		toAddr: addressList(value.to),
		ccAddr: addressList(value.cc) || null,
		bccAddr: addressList(value.bcc) || null,
		subject: typeof value.subject === "string" ? value.subject : null,
		textBody: text || null,
		htmlBody: html || null,
		inReplyTo: Array.isArray(value.inReplyTo) ? (value.inReplyTo as string[])[0] ?? null : null,
		references,
	});

	const uploads: AttachmentContent[] = [];
	for (const part of (value.attachments as Array<{ blobId?: string; name?: string; type?: string; disposition?: string; cid?: string }> | undefined) ?? []) {
		if (!part || typeof part !== "object") continue;
		const blob = part.blobId ? decodeBlobId(part.blobId) : null;
		if (!blob || blob.kind !== "up") continue;
		const upload = await readUpload(ctx, blob.id);
		if (!upload) continue;
		uploads.push({ filename: part.name ?? upload.name ?? "attachment", type: part.type ?? upload.type, content: upload.content, disposition: part.disposition === "inline" ? ("inline" as const) : ("attachment" as const), contentId: part.cid ?? null });
	}
	if (uploads.length) {
		try {
			await storeMessageAttachments(ctx.env, id, uploads);
		} catch (error) {
			await ctx.db.delete(messages).where(eq(messages.id, id));
			return { error: { type: "tooLarge", description: error instanceof Error ? error.message : "Attachments rejected" } };
		}
	}
	return { id };
}

export const emailSet: JmapMethodHandler = async (ctx, args) => {
	const oldState = await getEmailState(ctx);
	if (args.ifInState && args.ifInState !== oldState) return { type: "stateMismatch" };
	// Arg-level errors are answered before any write commits (RFC 8620 §3.6.2).
	if (args.destroy !== undefined && args.destroy !== null && !Array.isArray(args.destroy)) throw invalidArguments("destroy must be an array of ids");
	// Response keys are computed before any write: key coercion on a malformed
	// id would otherwise throw inside the loop after earlier destroys committed.
	const destroyKeys = safeIdKeys((args.destroy ?? []) as unknown[]);
	const destroyItems = ((args.destroy ?? []) as unknown[]).map((id, index) => ({ id, key: destroyKeys[index] }));
	const accessible = await listAccessibleMailboxIdSet(ctx);
	const mailboxRows = await listJmapMailboxes(ctx);
	const writable = new Set(mailboxRows.filter((row) => row.permission !== "read_only").map((row) => row.id));
	// Moving or deleting mail needs full_access, as in the REST routes (canManage); delegates keep flags and drafts.
	const manageable = new Set(mailboxRows.filter((row) => row.permission === "full_access").map((row) => row.id));
	// Client-controlled keys: a null-prototype map keeps "__proto__" an own property.
	const created: Record<string, unknown> = Object.create(null);
	const notCreated: Record<string, unknown> = Object.create(null);
	const updated: Record<string, null> = Object.create(null);
	const notUpdated: Record<string, unknown> = Object.create(null);
	const destroyed: string[] = [];
	const notDestroyed: Record<string, unknown> = Object.create(null);

	for (const [creationId, value] of Object.entries((args.create ?? {}) as Record<string, Record<string, unknown>>)) {
		if (!value || typeof value !== "object") {
			notCreated[creationId] = { type: "invalidProperties", description: "The record must be an object" };
			continue;
		}
		const result = await createDraft(ctx, value, writable);
		if ("error" in result) {
			notCreated[creationId] = result.error;
			continue;
		}
		ctx.createdIds[creationId] = result.id;
		const [row] = await loadMessages(ctx, [result.id]);
		created[creationId] = row ? buildEmailObject(row, [], { fetchBodies: false, maxBodyValueBytes: 0, promotionModes: await promotionModesOf(ctx, [row]) }) : { id: result.id };
	}

	const updates = Object.entries((args.update ?? {}) as Record<string, Record<string, unknown>>);
	const rows = await loadMessages(ctx, updates.map(([id]) => id));
	const byId = new Map(rows.map((row) => [row.id, row]));
	for (const [id, patch] of updates) {
		const row = byId.get(id);
		if (!row || !row.mailboxId) {
			notUpdated[id] = { type: "notFound" };
			continue;
		}
		if (!writable.has(row.mailboxId)) {
			notUpdated[id] = { type: "forbidden" };
			continue;
		}
		if (!patch || typeof patch !== "object") {
			notUpdated[id] = { type: "invalidProperties", description: "The patch must be an object" };
			continue;
		}
		const move = targetFromMailboxIds(row, patch, accessible);
		if (move && "error" in move) {
			notUpdated[id] = move.error;
			continue;
		}
		if (move && !manageable.has(row.mailboxId)) {
			notUpdated[id] = { type: "forbidden", description: "Moving mail needs full access to the mailbox" };
			continue;
		}
		if (move && typeof move.folderId === "string") {
			// A folder id in a mailboxIds patch is client input: it must be a folder of the message's own mailbox.
			const [folder] = await ctx.db.select({ id: folders.id }).from(folders).where(and(eq(folders.id, move.folderId), eq(folders.mailboxId, row.mailboxId))).limit(1);
			if (!folder) {
				notUpdated[id] = { type: "invalidProperties", properties: ["mailboxIds"], description: "Unknown folder" };
				continue;
			}
		}
		const flags = keywordsFromPatch(patch);
		const set: Partial<MessageRow> = {};
		if (flags.read !== undefined) set.read = flags.read;
		if (flags.starred !== undefined) set.starred = flags.starred;
		if (move) {
			if (move.status !== undefined) Object.assign(set, { status: move.status }, privateDraftForStatus(move.status));
			if (move.folderId !== undefined) set.folderId = move.folderId;
		}
		if (Object.keys(set).length) await ctx.db.update(messages).set(set).where(eq(messages.id, id));
		// Moved into Drafts, the message is gone for the mailbox's other readers.
		if (set.privateDraft && !row.privateDraft) await logMessageHidden(ctx.db, row);
		updated[id] = null;
	}

	// JMAP destroy is permanent; Mailflare keeps a trash, so destroy moves there
	// and a second destroy from Trash deletes the row.
	// Only strings may bind in the id lookup; anything else is a per-record
	// notFound, the same answer an unknown string id gets.
	const destroyRows = await loadMessages(ctx, destroyItems.map((item) => item.id).filter((id): id is string => typeof id === "string"));
	const destroyById = new Map(destroyRows.map((row) => [row.id, row]));
	for (const { id, key } of destroyItems) {
		if (typeof id !== "string") {
			notDestroyed[key] = { type: "notFound" };
			continue;
		}
		const row = destroyById.get(id);
		if (!row || !row.mailboxId) {
			notDestroyed[id] = { type: "notFound" };
			continue;
		}
		// Delegates may delete their own drafts; anything else needs full_access.
		const ownDraft = row.status === "draft" && row.userId === ctx.auth.userId;
		if (!writable.has(row.mailboxId) || !(manageable.has(row.mailboxId) || ownDraft)) {
			notDestroyed[id] = { type: "forbidden" };
			continue;
		}
		if (row.status === "trash" || row.status === "draft") await deleteMessageWithObjects(ctx.env, ctx.db, row.id, row.rawR2Key);
		else await ctx.db.update(messages).set({ status: "trash", folderId: null }).where(eq(messages.id, id));
		destroyed.push(id);
	}

	// Spread back to a plain object so a "__proto__" id survives as an own
	// property without changing the response's object shape for callers.
	return { accountId: ctx.accountId, oldState, newState: await getEmailState(ctx), created: { ...created }, updated: { ...updated }, destroyed, notCreated: { ...notCreated }, notUpdated: { ...notUpdated }, notDestroyed: { ...notDestroyed } };
};

/**
 * Import one uploaded `message/rfc822` blob as a draft (RFC 8621 §4.8). Clients
 * that compose MIME locally send by uploading it, importing it into Drafts and
 * then submitting it, so this is the first half of their send path. The raw
 * bytes are kept verbatim under `drafts/` and the parsed headers fill the
 * columns the rest of Mailflare reads, including `providerMessageId`, which is
 * what lets a client find its own draft again with a Message-ID header filter.
 */
async function importEmail(ctx: JmapContext, value: Record<string, unknown>, writable: Set<string>): Promise<{ id: string } | { error: JmapSetError }> {
	const target = resolveDraftsMailbox(value.mailboxIds, writable);
	if ("error" in target) return target;

	const blob = typeof value.blobId === "string" ? decodeBlobId(value.blobId) : null;
	if (!blob || blob.kind !== "up") return { error: { type: "blobNotFound", description: "blobId must name an upload from this account" } };
	const upload = await readUpload(ctx, blob.id);
	if (!upload) return { error: { type: "blobNotFound", description: "No such upload" } };
	if (upload.content.byteLength === 0) return { error: { type: "invalidEmail", description: "The blob is empty" } };
	if (upload.content.byteLength > LIMITS.maxSizeUpload) return { error: { type: "tooLarge", description: "The message exceeds maxSizeUpload" } };

	let parsed: Awaited<ReturnType<typeof parseRawMime>>;
	try {
		parsed = await parseRawMime(upload.content);
	} catch (error) {
		return { error: { type: "invalidEmail", description: error instanceof Error ? error.message : "The blob is not a MIME message" } };
	}
	if (!parsed.fromAddr) return { error: { type: "invalidEmail", description: "The message has no From header" } };

	let sender: { fromAddr: string; mailboxId: string };
	try {
		sender = await getAuthorizedSenderAddress(ctx.env, { userId: ctx.auth.userId, from: parsed.fromAddr, mailboxId: target.mailboxId });
	} catch (error) {
		return { error: { type: "forbidden", description: error instanceof Error ? error.message : "Cannot send from that address" } };
	}

	const flags = importFlags(value.keywords);
	const id = await insertDraft(ctx, {
		mailboxId: sender.mailboxId,
		fromAddr: sender.fromAddr,
		toAddr: parsed.toAddr ?? "",
		ccAddr: parsed.ccAddr,
		bccAddr: parsed.bccAddr,
		subject: parsed.subject,
		textBody: parsed.text,
		htmlBody: parsed.html,
		inReplyTo: parsed.inReplyTo,
		references: parsed.references.length ? parsed.references.join(" ") : null,
		read: flags.read,
		starred: flags.starred,
		// Angle brackets are kept, as inbound rows store them.
		providerMessageId: parsed.messageId,
		threadId: await resolveThreadId(ctx.db, {
			mailboxId: sender.mailboxId,
			messageId: parsed.messageId,
			inReplyTo: parsed.inReplyTo,
			references: parsed.references,
		}),
		createdAt: parseReceivedAt(value.receivedAt) ?? parsed.date ?? new Date(),
	});

	// Nothing may be left half-imported, so the row and the bytes go together.
	let rawR2Key: string | null = null;
	try {
		rawR2Key = await storeRawDraftMime(ctx, id, upload.content);
		await ctx.db.update(messages).set({ rawR2Key }).where(eq(messages.id, id));
		if (parsed.attachments.length) await storeMessageAttachments(ctx.env, id, parsed.attachments);
	} catch (error) {
		try {
			await deleteMessageWithObjects(ctx.env, ctx.db, id, rawR2Key);
		} catch (cleanupError) {
			console.error(`Failed to clean up rejected Email/import draft ${id}`, cleanupError);
		}
		return { error: { type: "tooLarge", description: error instanceof Error ? error.message : "Attachments rejected" } };
	}
	// The bytes belong to the message now, so release the upload.
	try {
		await deleteUpload(ctx, blob.id);
	} catch (error) {
		// The import is already complete. Failing it here would make a client retry
		// and create a duplicate draft merely because temporary cleanup failed.
		console.warn(`Failed to delete claimed JMAP upload ${blob.id}`, error);
	}
	return { id };
}

export const emailImport: JmapMethodHandler = async (ctx, args) => {
	const oldState = await getEmailState(ctx);
	if (args.ifInState && args.ifInState !== oldState) return { type: "stateMismatch" };
	const emails = (args.emails ?? {}) as Record<string, Record<string, unknown>>;
	if (Object.keys(emails).length > LIMITS.maxObjectsInSet) throw new JmapError("requestTooLarge");
	const writable = new Set((await listJmapMailboxes(ctx)).filter((row) => row.permission !== "read_only").map((row) => row.id));
	// Client-controlled keys: a null-prototype map keeps "__proto__" an own property.
	const created: Record<string, unknown> = Object.create(null);
	const notCreated: Record<string, unknown> = Object.create(null);

	for (const [creationId, value] of Object.entries(emails)) {
		const result = await importEmail(ctx, value ?? {}, writable);
		if ("error" in result) {
			notCreated[creationId] = result.error;
			continue;
		}
		ctx.createdIds[creationId] = result.id;
		const [row] = await loadMessages(ctx, [result.id]);
		if (!row) {
			notCreated[creationId] = { type: "serverFail", description: "The imported message could not be read back" };
			continue;
		}
		// The same values Email/get would answer, so the client can act on them straight away.
		const object = buildEmailObject(row, (await loadAttachmentsByMessage(ctx, [row.id])).get(row.id) ?? [], { fetchBodies: false, maxBodyValueBytes: 0, promotionModes: await promotionModesOf(ctx, [row]) });
		created[creationId] = { id: object.id, blobId: object.blobId, threadId: object.threadId, size: object.size };
	}

	return { accountId: ctx.accountId, oldState, newState: await getEmailState(ctx), created: { ...created }, notCreated: { ...notCreated } };
};

export const emailUnsupported = (method: string): JmapMethodHandler => async () => ({ type: "unknownMethod", description: `${method} is not supported` });

/** Thread/get: every message sharing a thread key, oldest first. */
export const threadGet: JmapMethodHandler = async (ctx, args) => {
	const ids = stringArrayArg(args.ids, "ids");
	if (!ids) throw new JmapError("requestTooLarge", "Thread/get needs an explicit list of ids");
	const { ids: accessible, condition } = await scope(ctx);
	const threadKey = sql<string>`coalesce(${messages.threadId}, ${messages.id})`;
	// Same D1 bound-parameter budget as loadMessages; dedupe so a repeated
	// thread id cannot list its messages twice within one group.
	const batch = Math.max(1, 100 - accessible.length - DRAFT_FILTER_PARAMS);
	const unique = [...new Set(ids)];
	const rows: { id: string; thread: string }[] = [];
	for (let offset = 0; offset < unique.length; offset += batch) {
		rows.push(
			...(await ctx.db
				.select({ id: messages.id, thread: threadKey })
				.from(messages)
				.where(and(condition, inArray(threadKey, unique.slice(offset, offset + batch))))
				.orderBy(asc(messages.createdAt)))
		);
	}
	const grouped = new Map<string, string[]>();
	for (const row of rows) grouped.set(row.thread, [...(grouped.get(row.thread) ?? []), row.id]);
	return {
		accountId: ctx.accountId,
		state: await getEmailState(ctx),
		list: Array.from(grouped, ([id, emailIds]) => ({ id, emailIds })),
		notFound: ids.filter((id) => !grouped.has(id)),
	};
};

export const threadChanges: JmapMethodHandler = async (ctx, args) => threadChangesSince(ctx, args);

/** SearchSnippet/get: the subject and a body excerpt around the first match, with <mark> tags. */
export const searchSnippetGet: JmapMethodHandler = async (ctx, args) => {
	const ids = stringArrayArg(args.emailIds, "emailIds") ?? [];
	if (args.filter !== undefined && args.filter !== null && typeof args.filter !== "object") throw invalidArguments("filter must be an object");
	const filter = (args.filter ?? {}) as { text?: string; subject?: string; body?: string };
	const termValue = filter.text ?? filter.body ?? filter.subject ?? "";
	if (typeof termValue !== "string") throw invalidArguments("SearchSnippet filter fields must be strings");
	const term = termValue.trim();
	const rows = await loadMessages(ctx, ids);
	const found = new Set<string>();
	const escape = (value: string) => value.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char]!);
	const highlight = (value: string | null) => {
		if (!value) return null;
		if (!term) return escape(value);
		const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "ig");
		return escape(value).replace(re, (match) => `<mark>${match}</mark>`);
	};
	const list = rows.map((row) => {
		found.add(row.id);
		const body = row.textBody ?? row.snippet ?? "";
		let excerpt: string | null = null;
		if (term) {
			const index = body.toLowerCase().indexOf(term.toLowerCase());
			if (index >= 0) excerpt = highlight(body.slice(Math.max(index - 80, 0), index + 160));
		}
		return { emailId: row.id, subject: highlight(row.subject), preview: excerpt };
	});
	return { accountId: ctx.accountId, list, notFound: ids.filter((id) => !found.has(id)) };
};

export { count, desc, mailboxRefCondition, invalidArguments };
