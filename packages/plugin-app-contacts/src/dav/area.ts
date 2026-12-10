import { addressBookCollectionId, etagSeqs } from "@mailflare/plugin-sdk/host/lib/dav/changes";
import { collectionPath, etagOf, memberResponse, type DavContext, type Member } from "@mailflare/plugin-sdk/host/lib/dav/collections";
import { el, LIST_PAGE, MAX_LISTED, NS, streamMultistatus } from "@mailflare/plugin-sdk/host/lib/dav/common";
import { children, invalidFilter, MAX_REPORT_RESULTS, unsupportedFilter } from "@mailflare/plugin-sdk/host/lib/dav/reports";
import type { DavAreaAdapter } from "@mailflare/plugin-sdk/host/lib/dav/area";
import type { DavElement } from "@mailflare/plugin-sdk/host/lib/dav/xml";
import { escapeXml, type DavResponse } from "@mailflare/plugin-sdk/host/lib/dav/xml-writer";
import { deleteCard, putCard } from "./card-write";
import { ensureSeeded } from "./contact-seed";
import { cardMatches, CARD_CHUNK, countCards, listCards, liveCardNames, loadCardBodies, loadCardMetaByNames, MAX_CARDS, pageCards, planCardChunks, type Card, type CardMeta, type PropFilter, type TextMatch } from "./card-store";

/** CardDAV: the `addressbooks` area, as Contacts answers for it. Registered as `dav.areas` in this package's index.ts. */

const RESOURCE_LIMIT = 1_048_576;

export function cardMember(card: CardMeta | Card, seqs: Map<string, number>): Member {
	return { name: card.name, etag: etagOf(seqs, card.id, card.updatedAt), lastModified: card.updatedAt, contentType: "text/vcard; charset=utf-8", size: card.size, body: "body" in card ? () => card.body : undefined };
}

function parseCardFilter(root: DavElement): { filters: PropFilter[]; allOf: boolean; limit: number | null } | null | "invalid" {
	const filter = children(root, NS.carddav, "filter");
	if (filter.length > 1) return "invalid";
	const filters: PropFilter[] = [];
	for (const prop of filter[0]?.children ?? []) {
		const name = prop.attrs.name?.toUpperCase();
		if (prop.ns !== NS.carddav || prop.name !== "prop-filter" || !(name === "FN" || name === "EMAIL" || name === "UID")) return null;
		const matches: TextMatch[] = [];
		let undefinedOnly = false;
		for (const part of prop.children) {
			if (part.ns !== NS.carddav) return null;
			if (part.name === "is-not-defined") undefinedOnly = true;
			else if (part.name === "text-match") {
				const matchType = part.attrs["match-type"] ?? "contains";
				const collation = part.attrs.collation ?? "i;unicode-casemap";
				if (!["contains", "equals", "starts-with", "ends-with"].includes(matchType) || !["i;unicode-casemap", "i;ascii-casemap", "i;octet"].includes(collation)) return null;
				matches.push({ value: part.text, matchType: matchType as TextMatch["matchType"], negate: part.attrs["negate-condition"] === "yes", caseSensitive: collation === "i;octet" });
			} else return null;
		}
		filters.push({ name, matches, allOf: prop.attrs.test === "allof", undefinedOnly });
	}
	const limit = children(root, NS.carddav, "limit")[0]?.children.find((child) => child.ns === NS.carddav && child.name === "nresults")?.text.trim();
	if (limit !== undefined && !/^[0-9]{1,6}$/.test(limit)) return "invalid";
	return { filters, allOf: filter[0]?.attrs.test === "allof", limit: limit === undefined ? null : Number(limit) };
}


const wantsData = (wanted: DavElement | undefined) => wanted?.name === "prop" && wanted.children.some((child) => child.ns === NS.carddav && child.name === "address-data");

async function addressBookQuery(ctx: DavContext, root: DavElement, wanted: DavElement | undefined): Promise<Response> {
	const area = "addressbooks";
	const query = parseCardFilter(root);
	if (query === "invalid") return invalidFilter(area);
	if (!query) return unsupportedFilter(area);
	const href = collectionPath(area, ctx.userId);
	const cards = await listCards(ctx.env, ctx.userId, MAX_CARDS);
	let truncated = cards.length > MAX_CARDS;
	let matched = cards.slice(0, MAX_CARDS).filter((card) => cardMatches(card, query.filters, query.allOf));
	const cap = Math.min(query.limit ?? MAX_REPORT_RESULTS, MAX_REPORT_RESULTS);
	if (matched.length > cap) {
		matched = matched.slice(0, cap);
		truncated = true;
	}
	const seqs = await etagSeqs(ctx.env, addressBookCollectionId(ctx.userId), matched.map((card) => card.id));
	const wantsBody = wantsData(wanted);
	async function* chunks(): AsyncGenerator<DavResponse[]> {
		if (!matched.length) yield [];
		for (const plan of planCardChunks(matched)) {
			const loaded = wantsBody ? await loadCardBodies(ctx.env, ctx.userId, plan) : plan;
			yield await Promise.all(loaded.map((card) => memberResponse(area, ctx, cardMember(card, seqs), wanted)));
		}
	}
	return streamMultistatus(chunks(), { href, trailer: () => (truncated ? [{ href, status: 507, error: "<D:number-of-matches-within-limits/>" }] : []) });
}


const adapter: DavAreaAdapter = {
	area: "addressbooks",
	suffix: ".vcf",
	contentType: "text/vcard; charset=utf-8",
	supportedReports: [`<CR:addressbook-multiget/>`, `<CR:addressbook-query/>`, `<D:sync-collection/>`],
	reportNs: NS.carddav,
	reportNames: ["addressbook-multiget", "addressbook-query"],
	dataElement: "address-data",
	dataPrecondition: { name: "supported-address-data", prefix: "CR" },
	unsupportedData(data) {
		const type = data.attrs["content-type"];
		return !!type && !["text/vcard", "text/x-vcard"].includes(type);
	},
	collectionProperties(_ctx, settings) {
		return [
			{ ns: NS.carddav, name: "supported-address-data", value: () => el(NS.carddav, "supported-address-data", `<CR:address-data-type content-type="text/vcard" version="3.0"/><CR:address-data-type content-type="text/vcard" version="4.0"/>`) },
			{ ns: NS.carddav, name: "max-resource-size", value: () => el(NS.carddav, "max-resource-size", String(RESOURCE_LIMIT)) },
			{ ns: NS.carddav, name: "addressbook-description", value: async () => el(NS.carddav, "addressbook-description", escapeXml((await settings())?.description ?? "")) },
		];
	},
	count: (ctx) => countCards(ctx.env, ctx.userId),
	pages: (ctx) => pageCards(ctx.env, ctx.userId, LIST_PAGE, MAX_LISTED),
	async load(ctx, name) {
		const [meta] = await loadCardMetaByNames(ctx.env, ctx.userId, [name]);
		const [card] = meta ? await loadCardBodies(ctx.env, ctx.userId, [meta]) : [];
		return card ? cardMember(card, await etagSeqs(ctx.env, addressBookCollectionId(ctx.userId), [card.id])) : null;
	},
	async loadMeta(ctx, name) {
		const [meta] = await loadCardMetaByNames(ctx.env, ctx.userId, [name]);
		return meta ? cardMember(meta, await etagSeqs(ctx.env, addressBookCollectionId(ctx.userId), [meta.id])) : null;
	},
	multigetSize: CARD_CHUNK,
	async *multiget(ctx, names, wanted, found) {
		const metas = await loadCardMetaByNames(ctx.env, ctx.userId, names);
		const seqs = await etagSeqs(ctx.env, addressBookCollectionId(ctx.userId), metas.map((card) => card.id));
		const out: DavResponse[] = [];
		for (const plan of planCardChunks(metas)) for (const card of wantsData(wanted) ? await loadCardBodies(ctx.env, ctx.userId, plan) : plan) {
			found.add(card.name);
			out.push(await memberResponse("addressbooks", ctx, cardMember(card, seqs), wanted));
		}
		yield out;
	},
	query: addressBookQuery,
	liveNames: liveCardNames,
	hiddenNames: async () => new Map<string, string>(),
	put: (ctx, name, request) => putCard(ctx, name, request),
	remove: deleteCard,
	beforeRead: ensureSeeded,
};

export default adapter;
