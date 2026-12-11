import { davArea } from "./area";
import { changesSince, currentSeq, ensureSyncState, etagSeqs, formatSyncToken } from "./changes";
import { collectionIdFor, collectionPath, etagOf, listMembers, memberResponse, type Area, type DavContext, type Member } from "./collections";
import { inChunks, NS, precondition, streamMultistatus, text, wantedProps } from "./common";
import type { DavElement } from "./xml";
import type { DavResponse } from "./xml-writer";

/** Hrefs one multiget may name; more is 403 `number-of-matches-within-limits`. */
export const MAX_MULTIGET_HREFS = 200;
/** Resources a query report returns; the rest is cut with a 507 for the collection (RFC 4791 section 9 / RFC 6578 section 3.6). */
export const MAX_REPORT_RESULTS = 1000;
const MEMBER_NAME = /^[A-Za-z0-9._~@+=-]{1,200}$/;

export const children = (element: DavElement, ns: string, name: string) => element.children.filter((child) => child.ns === ns && child.name === name);
export const tooMany = () => precondition(403, "number-of-matches-within-limits");

/** The collection-relative resource name an href points at, or null for anything that is not a resource of this collection on this origin. */
export function memberNameFromHref(raw: string, area: Area, ctx: DavContext): string | null {
	const value = raw.trim();
	if (!value || value.length > 2048) return null;
	let url: URL;
	try {
		url = new URL(value, ctx.origin);
	} catch {
		return null;
	}
	const base = collectionPath(area, ctx.userId);
	// Same host, any scheme: behind a TLS proxy the request URL may say http while the client addresses https.
	if (url.host !== new URL(ctx.origin).host || !url.pathname.startsWith(base)) return null;
	let name: string;
	try {
		name = decodeURIComponent(url.pathname.slice(base.length));
	} catch {
		return null;
	}
	return MEMBER_NAME.test(name) && name.endsWith(davArea(area).suffix) ? name : null;
}

/** A `calendar-data` or `address-data` request this server cannot honour: expansion, recurrence limiting, another media type or version. */
function unsupportedData(wanted: DavElement | undefined, area: Area): boolean {
	const adapter = davArea(area);
	const data = wanted?.children.find((child) => child.ns === adapter.reportNs && child.name === adapter.dataElement);
	if (!data) return false;
	if (data.children.some((child) => ["expand", "limit-recurrence-set"].includes(child.name))) return true;
	return adapter.unsupportedData(data);
}

const notFound = (area: Area, ctx: DavContext, name: string): DavResponse => ({ href: collectionPath(area, ctx.userId) + name, status: 404 });

export const invalidFilter = (area: Area) => precondition(403, "valid-filter", davArea(area).dataPrecondition.prefix);
export const unsupportedFilter = (area: Area) => precondition(403, "supported-filter", davArea(area).dataPrecondition.prefix);

/** Wrap members already in memory as response chunks of 90, rendering each only when its turn comes. */
export async function* respond(area: Area, ctx: DavContext, members: Member[], wanted: DavElement | undefined): AsyncGenerator<DavResponse[]> {
	yield* inChunks(members, 90, (chunk) => Promise.all(chunk.map((member) => memberResponse(area, ctx, member, wanted))));
}

async function multiget(area: Area, ctx: DavContext, root: DavElement, wanted: DavElement | undefined): Promise<Response> {
	const hrefs = children(root, NS.dav, "href");
	if (hrefs.length > MAX_MULTIGET_HREFS) return tooMany();
	const names = new Set<string>();
	const invalid: string[] = [];
	for (const element of hrefs) {
		const name = memberNameFromHref(element.text, area, ctx);
		if (name) names.add(name);
		else invalid.push(element.text.trim());
	}
	const requested = [...names];
	const found = new Set<string>();
	async function* chunks(): AsyncGenerator<DavResponse[]> {
		const adapter = davArea(area);
		if (!requested.length) yield [];
		for (let i = 0; i < requested.length; i += adapter.multigetSize) yield* adapter.multiget(ctx, requested.slice(i, i + adapter.multigetSize), wanted, found);
	}
	// Hrefs that are not this user's resources, are not there or are hidden all look the same: a 404 of their own.
	const trailer = () => [...requested.filter((name) => !found.has(name)).map((name) => notFound(area, ctx, name)), ...invalid.map((href): DavResponse => ({ href, status: 404 }))];
	return streamMultistatus(chunks(), { href: collectionPath(area, ctx.userId), trailer });
}

async function syncCollection(area: Area, ctx: DavContext, root: DavElement, wanted: DavElement | undefined): Promise<Response> {
	const level = children(root, NS.dav, "sync-level")[0]?.text.trim();
	if (level === "infinite" || level === "infinity") return precondition(403, "sync-traversal-supported");
	if (level !== "1") return text(400, "sync-level must be 1");
	const tokenElement = children(root, NS.dav, "sync-token")[0];
	if (!tokenElement || !wanted || wanted.name !== "prop") return text(400, "sync-token and prop are required");
	const token = tokenElement.text.trim();
	const cid = collectionIdFor(area, ctx.userId);
	const path = collectionPath(area, ctx.userId);
	const lightWanted = wanted;
	const live = (member: Omit<Member, "body">) => memberResponse(area, ctx, member, lightWanted);

	if (!token) {
		// First sync: the position is read before the listing, so a change made meanwhile is reported again next time.
		const { epoch } = await ensureSyncState(ctx.env, cid);
		const seq = await currentSeq(ctx.env, cid);
		const members = await listMembers(area, ctx);
		if (members === "truncated") return precondition(507, "number-of-matches-within-limits");
		const pages = (async function* (): AsyncGenerator<DavResponse[]> {
			for await (const page of members) yield await Promise.all(page.map(live));
		})();
		return streamMultistatus(pages, { href: path, syncToken: formatSyncToken(ctx.origin, cid, epoch, seq) });
	}
	const result = await changesSince(ctx.env, cid, token);
	if (result === "invalid") return precondition(403, "valid-sync-token");
	const keys = result.changes.map((change) => change.objectKey);
	const adapter = davArea(area);
	const names = await adapter.liveNames(ctx.env, ctx.userId, keys);
	const seqs = await etagSeqs(ctx.env, cid, [...names.keys()]);
	const suffix = adapter.suffix;
	// Gone or hidden: a destroyed resource carries the name it had in the change log, a hidden one still has its row.
	const gone = result.changes.filter((change) => !names.has(change.objectKey));
	const hidden = await adapter.hiddenNames(ctx.env, ctx.userId, gone.filter((change) => change.type !== "destroyed").map((change) => change.objectKey));
	const nameOfGone = new Map(gone.map((change) => [change.objectKey, change.name ?? hidden.get(change.objectKey) ?? `${change.objectKey}${suffix}`]));
	const responses: DavResponse[] = [];
	for (const key of keys) {
		const row = names.get(key);
		if (row) responses.push(await live({ name: row.name, etag: etagOf(seqs, key, row.updatedAt), lastModified: row.updatedAt, contentType: adapter.contentType }));
		else responses.push({ href: path + nameOfGone.get(key)!, status: 404 });
	}
	const { epoch } = await ensureSyncState(ctx.env, cid);
	const trailer = () => (result.hasMore ? [{ href: path, status: 507, error: "<D:number-of-matches-within-limits/>" }] : []);
	return streamMultistatus(inChunks(responses, 90, (chunk) => chunk), { href: path, trailer, syncToken: formatSyncToken(ctx.origin, cid, epoch, result.seq) });
}

/** REPORT on a calendar or address book collection. The body has been size-checked and parsed already. */
export async function handleReport(area: Area, ctx: DavContext, root: DavElement): Promise<Response> {
	const adapter = davArea(area);
	const wanted = wantedProps(root);
	const inArea = root.ns === adapter.reportNs && adapter.reportNames.includes(root.name);
	const sync = root.ns === NS.dav && root.name === "sync-collection";
	if (!inArea && !sync) return precondition(403, "supported-report");
	if (!sync && unsupportedData(wanted, area)) return precondition(403, adapter.dataPrecondition.name, adapter.dataPrecondition.prefix);
	if (sync) return syncCollection(area, ctx, root, wanted);
	if (root.name.endsWith("multiget")) return multiget(area, ctx, root, wanted);
	return adapter.query(ctx, root, wanted);
}
