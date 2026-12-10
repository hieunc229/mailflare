import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { davCollections } from "@/db/schema";
import { davArea } from "./area";
import { ensureSyncState, etagFromSeq, formatSyncToken, currentSeq, addressBookCollectionId, calendarCollectionId } from "./changes";
import { collection, el, href, MAX_LISTED, NS, precondition, selectProps, streamMultistatus, XML_HEADERS, type ListedRow, type Property } from "./common";
import type { DavElement } from "./xml";
import { escapeXml, multistatus, type DavResponse } from "./xml-writer";

export type Area = "calendars" | "addressbooks";
export type DavContext = { env: CloudflareEnv; userId: string; email: string; name: string; timeZone: string | null; origin: string };

export const collectionPath = (area: Area, userId: string) => `/dav/${area}/${userId}/default/`;
export const collectionIdFor = (area: Area, userId: string) => (area === "calendars" ? calendarCollectionId(userId) : addressBookCollectionId(userId));

const RESOURCE_LIMIT = 1_048_576;
// PROPPATCH is not served, so write-properties is not claimed.
const PRIVILEGES = ["read", "write", "write-content", "bind", "unbind", "read-current-user-privilege-set"];

/** A resource as the report and PROPFIND code sees it: what the live properties need, with the body produced on demand. */
export type Member = { name: string; etag: string; lastModified: Date; contentType: string; /** Known without the body (a stored card), so the length is cheap. */ size?: number; body?: () => string };

export const etagOf = (seqs: Map<string, number>, key: string, updatedAt: Date) => etagFromSeq(seqs.get(key), updatedAt);

const once = <T>(make: () => T): (() => T) => {
	let value: T | undefined;
	let made = false;
	return () => {
		if (!made) {
			value = make();
			made = true;
		}
		return value as T;
	};
};

/** Live properties of one resource. Without a `body` the data and length properties are not offered (404 propstat). */
export function memberProperties(area: Area, member: Member): Property[] {
	const props: Property[] = [
		{ ns: NS.dav, name: "getetag", value: () => el(NS.dav, "getetag", escapeXml(member.etag)) },
		{ ns: NS.dav, name: "getcontenttype", value: () => el(NS.dav, "getcontenttype", escapeXml(member.contentType)) },
		{ ns: NS.dav, name: "getlastmodified", value: () => el(NS.dav, "getlastmodified", member.lastModified.toUTCString()) },
		{ ns: NS.dav, name: "resourcetype", value: () => el(NS.dav, "resourcetype") },
	];
	const body = member.body;
	if (member.size !== undefined) props.push({ ns: NS.dav, name: "getcontentlength", value: () => el(NS.dav, "getcontentlength", String(member.size)) });
	else if (body) props.push({ ns: NS.dav, name: "getcontentlength", heavy: true, value: () => el(NS.dav, "getcontentlength", String(new TextEncoder().encode(body()).byteLength)) });
	if (body) {
		const adapter = davArea(area);
		props.push({ ns: adapter.reportNs, name: adapter.dataElement, heavy: true, value: () => el(adapter.reportNs, adapter.dataElement, escapeXml(body())) });
	}
	return props;
}

export const memberResponse = (area: Area, ctx: DavContext, member: Member, wanted: DavElement | undefined) => selectProps(wanted, { href: collectionPath(area, ctx.userId) + member.name, props: memberProperties(area, member) });

const privilegeSet = () => el(NS.dav, "current-user-privilege-set", PRIVILEGES.map((name) => `<D:privilege><D:${name}/></D:privilege>`).join(""));

/** Live properties of the calendar or address book collection. The expensive ones (stored settings, sync position) are read once and only when asked for. */
export function collectionProperties(area: Area, ctx: DavContext): Property[] {
	const cid = collectionIdFor(area, ctx.userId);
	const settings = once(async () => (await getDb(ctx.env).select().from(davCollections).where(eq(davCollections.id, cid)).limit(1))[0]);
	const token = once(async () => {
		// The epoch is read first so a fresh collection gets its state row before the position is taken.
		const { epoch } = await ensureSyncState(ctx.env, cid);
		return formatSyncToken(ctx.origin, cid, epoch, await currentSeq(ctx.env, cid));
	});
	const principal = `/dav/principals/${ctx.userId}/`;
	const calendar = area === "calendars";
	const props: Property[] = [
		{ ns: NS.dav, name: "resourcetype", value: () => collection(calendar ? el(NS.caldav, "calendar") : el(NS.carddav, "addressbook")) },
		{ ns: NS.dav, name: "displayname", value: async () => el(NS.dav, "displayname", escapeXml((await settings())?.displayName || (calendar ? "Mailflare" : "Contacts"))) },
		{ ns: NS.dav, name: "owner", value: () => el(NS.dav, "owner", href(principal)) },
		{ ns: NS.dav, name: "current-user-principal", value: () => el(NS.dav, "current-user-principal", href(principal)) },
		{ ns: NS.dav, name: "current-user-privilege-set", value: privilegeSet },
		{ ns: NS.dav, name: "supported-report-set", value: () => el(NS.dav, "supported-report-set", davArea(area).supportedReports.map((report) => `<D:supported-report><D:report>${report}</D:report></D:supported-report>`).join("")) },
		{ ns: NS.dav, name: "sync-token", value: async () => el(NS.dav, "sync-token", escapeXml(await token())) },
		{ ns: NS.cs, name: "getctag", value: async () => el(NS.cs, "getctag", escapeXml(await token())) },
	];
	props.push(...davArea(area).collectionProperties(ctx, settings));
	return props;
}

/**
 * The collection's members for PROPFIND depth 1 and the first sync, page by page with ETags (a statement per 1000
 * resources, so memory stays bounded). A body (needed only for `getcontentlength`) is not loaded; those properties are
 * answered 404 at depth 1. `"truncated"` above MAX_LISTED resources, counted up front so the answer can still be a 507.
 */
export async function listMembers(area: Area, ctx: DavContext): Promise<AsyncGenerator<Member[]> | "truncated"> {
	if ((await davArea(area).count(ctx)) > MAX_LISTED) return "truncated";
	const adapter = davArea(area);
	const pages = adapter.pages(ctx);
	const contentType = adapter.contentType;
	return (async function* () {
		for await (const page of pages) yield page.map((row: ListedRow) => ({ name: row.name, etag: row.etag, lastModified: row.updatedAt, contentType, size: row.size }));
	})();
}

/** PROPFIND on the collection itself and, at depth 1, on every member, streamed. */
export async function propfindCollection(area: Area, ctx: DavContext, wanted: DavElement | undefined, depth: "0" | "1"): Promise<Response> {
	const path = collectionPath(area, ctx.userId);
	const self = await selectProps(wanted, { href: path, props: collectionProperties(area, ctx) });
	if (depth === "0") return new Response(multistatus([self]), { status: 207, headers: XML_HEADERS });
	const members = await listMembers(area, ctx);
	if (members === "truncated") return precondition(507, "number-of-matches-within-limits");
	async function* responses(): AsyncGenerator<DavResponse[]> {
		let first = true;
		for await (const page of members as AsyncGenerator<Member[]>) {
			const out = await Promise.all(page.map((member) => memberResponse(area, ctx, member, wanted)));
			yield first ? [self, ...out] : out;
			first = false;
		}
		if (first) yield [self];
	}
	return streamMultistatus(responses(), { href: path });
}
