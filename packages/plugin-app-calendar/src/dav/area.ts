import { and } from "drizzle-orm";
import { validTimeZone } from "@mailflare/plugin-sdk/host/lib/calendar/feed";
import { calendarCollectionId, etagSeqs } from "@mailflare/plugin-sdk/host/lib/dav/changes";
import { collectionPath, etagOf, memberResponse, type DavContext, type Member } from "@mailflare/plugin-sdk/host/lib/dav/collections";
import { el, NS, streamMultistatus } from "@mailflare/plugin-sdk/host/lib/dav/common";
import { children, invalidFilter, MAX_REPORT_RESULTS, respond, tooMany, unsupportedFilter } from "@mailflare/plugin-sdk/host/lib/dav/reports";
import type { DavAreaAdapter } from "@mailflare/plugin-sdk/host/lib/dav/area";
import type { DavElement } from "@mailflare/plugin-sdk/host/lib/dav/xml";
import { escapeXml, type DavResponse } from "@mailflare/plugin-sdk/host/lib/dav/xml-writer";
import { deleteCalendarResource, putCalendarResource } from "./calendar-write";
import { calendarTimezoneObject, renderCalendarObject, resourceUpdatedAt, type CalendarResource } from "./calendar-render";
import { CALENDAR_CHUNK, countCalendar, endedBefore, hiddenCalendarNames, isDavMaster, listCalendar, liveCalendarNames, loadCalendarByNames, matchesUid, MAX_LISTED, MAX_QUERY_CANDIDATES, occursInRange, overlapsRange, pageCalendar, planCalendarChunks, releaseStored, withOverrides, withStored } from "./calendar-store";

/** CalDAV: the `calendars` area, as Calendar answers for it. Registered as `dav.areas` in this package's index.ts. */

const RESOURCE_LIMIT = 1_048_576;
/** Recurring events a single calendar-query may leave unresolved when the expansion budget ends; beyond this the request is refused. */
const MAX_EXHAUSTED = 25;
const MIN_DATE = Date.UTC(1900, 0, 1);
const MAX_DATE = Date.UTC(2200, 0, 1);

/** `YYYYMMDDTHHMMSSZ` as an instant, or null. */
function utcValue(value: string | undefined): number | null {
	const match = value?.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
	if (!match) return null;
	const at = Date.UTC(+match[1], +match[2] - 1, +match[3], +match[4], +match[5], +match[6]);
	return Number.isNaN(at) || new Date(at).toISOString().slice(0, 19).replace(/[-:]/g, "") + "Z" !== value ? null : at;
}

type CalendarQuery = { comp: "VEVENT" | "other"; range: { start: number; end: number } | null; uid: string | null };

/** Only the filters clients use: VCALENDAR/VEVENT with a time-range or a UID text-match. Anything else is `null`: 403 `supported-filter`. `"invalid"`: 403 `valid-filter`. */
function parseCalendarFilter(root: DavElement): CalendarQuery | null | "invalid" {
	const filters = children(root, NS.caldav, "filter");
	if (filters.length !== 1) return "invalid";
	const top = filters[0].children;
	if (top.length !== 1 || top[0].ns !== NS.caldav || top[0].name !== "comp-filter" || top[0].attrs.name?.toUpperCase() !== "VCALENDAR") return null;
	const inner = top[0].children;
	if (!inner.length) return { comp: "VEVENT", range: null, uid: null };
	if (inner.length !== 1 || inner[0].ns !== NS.caldav || inner[0].name !== "comp-filter") return null;
	const event = inner[0];
	const name = event.attrs.name?.toUpperCase();
	if (name !== "VEVENT") return event.children.length ? null : { comp: "other", range: null, uid: null };
	const query: CalendarQuery = { comp: "VEVENT", range: null, uid: null };
	for (const part of event.children) {
		if (part.ns !== NS.caldav) return null;
		if (part.name === "time-range" && !query.range) {
			const start = part.attrs.start === undefined ? MIN_DATE : utcValue(part.attrs.start);
			const end = part.attrs.end === undefined ? MAX_DATE : utcValue(part.attrs.end);
			if (start === null || end === null || end <= start) return "invalid";
			query.range = { start: Math.max(start, MIN_DATE), end: Math.min(end, MAX_DATE) };
		} else if (part.name === "prop-filter" && !query.uid && part.attrs.name?.toUpperCase() === "UID" && part.children.length === 1 && part.children[0].ns === NS.caldav && part.children[0].name === "text-match" && !part.children[0].attrs["negate-condition"]) {
			query.uid = part.children[0].text.trim();
			if (!query.uid) return "invalid";
		} else return null;
	}
	return query;
}


export function calendarMember(resource: CalendarResource, seqs: Map<string, number>, userZone?: string | null): Member {
	const updatedAt = resourceUpdatedAt(resource);
	const once = <T,>(make: () => T) => {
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
	return { name: resource.name, etag: etagOf(seqs, resource.id, updatedAt), lastModified: updatedAt, contentType: "text/calendar; charset=utf-8", body: once(() => renderCalendarObject(resource, userZone)) };
}

/** Whether a calendar answer renders the body: the data itself or its length (`getcontentlength` is only computed when asked for by name). */
const wantsCalendarBody = (wanted: DavElement | undefined) => wanted?.name === "prop" && wanted.children.some((child) => (child.ns === NS.caldav && child.name === "calendar-data") || (child.ns === NS.dav && child.name === "getcontentlength"));

/** Calendar resources as response chunks: each chunk (cut by stored size) has its bodies loaded only when the answer renders them, and they are dropped with it. */
export async function* respondCalendar(ctx: DavContext, resources: CalendarResource[], seqs: Map<string, number>, wanted: DavElement | undefined): AsyncGenerator<DavResponse[]> {
	if (!resources.length) yield [];
	const bodies = wantsCalendarBody(wanted);
	for (const plan of planCalendarChunks(resources)) {
		if (bodies) await withStored(ctx.env, ctx.userId, plan);
		yield await Promise.all(plan.map((resource) => memberResponse("calendars", ctx, calendarMember(resource, seqs, ctx.timeZone), wanted)));
		releaseStored(plan);
	}
}

async function calendarQuery(ctx: DavContext, root: DavElement, wanted: DavElement | undefined): Promise<Response> {
	const area = "calendars";
	const query = parseCalendarFilter(root);
	if (query === "invalid") return invalidFilter(area);
	if (!query) return unsupportedFilter(area);
	const href = collectionPath(area, ctx.userId);
	if (query.comp === "other") return streamMultistatus(respond(area, ctx, [], wanted), { href });
	const range = query.range ? { start: new Date(query.range.start), end: new Date(query.range.end) } : null;
	const where = and(range ? overlapsRange(range.start, range.end) : undefined, query.uid ? matchesUid(query.uid) : undefined);
	// Candidates in id order, a page at a time. A series that ended before the range cannot match and is skipped
	// without counting; scanning stops at MAX_LISTED rows, like the cap on the candidates themselves.
	const rows: CalendarResource[] = [];
	let truncated = false;
	for (let after: string | undefined, scanned = 0; ; ) {
		const page = await listCalendar(ctx.env, ctx.userId, MAX_QUERY_CANDIDATES, where, after);
		const cut = page.length > MAX_QUERY_CANDIDATES;
		const taken = cut ? page.slice(0, MAX_QUERY_CANDIDATES) : page;
		scanned += taken.length;
		rows.push(...(range ? taken.filter((resource) => !endedBefore(resource, range.start)) : taken));
		if (rows.length > MAX_QUERY_CANDIDATES || (cut && scanned >= MAX_LISTED)) {
			truncated = true;
			break;
		}
		if (!cut) break;
		after = taken[taken.length - 1].id;
	}
	const candidates = (query.uid ? rows.filter((resource) => resource.uid === query.uid) : rows).slice(0, MAX_QUERY_CANDIDATES);
	// Override rows are loaded only where they matter: a DAV series the master alone does not put in range (an override
	// may), and below, the series that are returned (their data needs them).
	const loaded = new Set<string>();
	let verdicts = range ? candidates.map((resource) => occursInRange(resource, range.start, range.end)) : [];
	if (range) {
		const undecided = candidates.filter((resource, i) => !verdicts[i].match && !verdicts[i].exhausted && isDavMaster(resource));
		await withOverrides(ctx.env, ctx.userId, undecided);
		for (const resource of undecided) loaded.add(resource.id);
		verdicts = candidates.map((resource, i) => (loaded.has(resource.id) ? occursInRange(resource, range.start, range.end) : verdicts[i]));
	}
	let exhausted = 0;
	const matched: CalendarResource[] = [];
	for (const [i, resource] of candidates.entries()) {
		if (range) {
			const result = verdicts[i];
			// A rule whose expansion ran out of budget may have an occurrence in range: it is returned, and the client filters.
			if (result.exhausted && ++exhausted > MAX_EXHAUSTED) return tooMany();
			if (!result.match && !result.exhausted) continue;
		}
		if (matched.length >= MAX_REPORT_RESULTS) {
			truncated = true;
			break;
		}
		matched.push(resource);
	}
	await withOverrides(ctx.env, ctx.userId, matched.filter((resource) => !loaded.has(resource.id)));
	const seqs = await etagSeqs(ctx.env, calendarCollectionId(ctx.userId), matched.map((resource) => resource.id));
	return streamMultistatus(respondCalendar(ctx, matched, seqs, wanted), { href, trailer: () => (truncated ? [{ href, status: 507, error: "<D:number-of-matches-within-limits/>" }] : []) });
}


const adapter: DavAreaAdapter = {
	area: "calendars",
	suffix: ".ics",
	contentType: "text/calendar; charset=utf-8",
	supportedReports: [`<C:calendar-multiget/>`, `<C:calendar-query/>`, `<D:sync-collection/>`],
	reportNs: NS.caldav,
	reportNames: ["calendar-multiget", "calendar-query"],
	dataElement: "calendar-data",
	dataPrecondition: { name: "supported-calendar-data", prefix: "C" },
	unsupportedData(data) {
		const type = data.attrs["content-type"];
		const version = data.attrs.version;
		return (!!type && type !== "text/calendar") || (!!version && version !== "2.0");
	},
	collectionProperties(ctx, settings) {
		return [
			{ ns: NS.caldav, name: "supported-calendar-component-set", value: () => el(NS.caldav, "supported-calendar-component-set", `<C:comp name="VEVENT"/>`) },
			{ ns: NS.caldav, name: "supported-calendar-data", value: () => el(NS.caldav, "supported-calendar-data", `<C:calendar-data content-type="text/calendar" version="2.0"/>`) },
			{ ns: NS.caldav, name: "max-resource-size", value: () => el(NS.caldav, "max-resource-size", String(RESOURCE_LIMIT)) },
			{ ns: NS.caldav, name: "min-date-time", value: () => el(NS.caldav, "min-date-time", "19000101T000000Z") },
			{ ns: NS.caldav, name: "max-date-time", value: () => el(NS.caldav, "max-date-time", "22000101T000000Z") },
			{ ns: NS.caldav, name: "max-instances", value: () => el(NS.caldav, "max-instances", "2000") },
			{ ns: NS.caldav, name: "max-attendees-per-instance", value: () => el(NS.caldav, "max-attendees-per-instance", "100") },
			{ ns: NS.caldav, name: "calendar-timezone", value: () => el(NS.caldav, "calendar-timezone", escapeXml(calendarTimezoneObject(validTimeZone(ctx.timeZone) ?? "UTC"))) },
			{ ns: NS.caldav, name: "calendar-description", value: async () => el(NS.caldav, "calendar-description", escapeXml((await settings())?.description ?? "")) },
			{ ns: NS.apple, name: "calendar-color", value: async () => el(NS.apple, "calendar-color", escapeXml((await settings())?.color ?? "")) },
			{ ns: NS.apple, name: "calendar-order", value: async () => el(NS.apple, "calendar-order", String((await settings())?.sortOrder ?? 0)) },
		];
	},
	count: (ctx) => countCalendar(ctx.env, ctx.userId),
	pages: (ctx) => pageCalendar(ctx.env, ctx.userId, calendarCollectionId(ctx.userId)),
	async load(ctx, name) {
		return this.loadMeta(ctx, name);
	},
	async loadMeta(ctx, name) {
		const [resource] = await loadCalendarByNames(ctx.env, ctx.userId, [name]);
		return resource ? calendarMember(resource, await etagSeqs(ctx.env, calendarCollectionId(ctx.userId), [resource.id]), ctx.timeZone) : null;
	},
	multigetSize: CALENDAR_CHUNK,
	async *multiget(ctx, names, wanted, found) {
		const resources = await loadCalendarByNames(ctx.env, ctx.userId, names, false);
		const seqs = await etagSeqs(ctx.env, calendarCollectionId(ctx.userId), resources.map((resource) => resource.id));
		for (const resource of resources) found.add(resource.name);
		yield* respondCalendar(ctx, resources, seqs, wanted);
	},
	query: calendarQuery,
	liveNames: liveCalendarNames,
	hiddenNames: hiddenCalendarNames,
	put: (ctx, name, request, own) => putCalendarResource(ctx, name, request, own.addresses),
	remove: deleteCalendarResource,
};

export default adapter;
