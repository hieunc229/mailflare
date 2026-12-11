import type { Area, DavContext, Member } from "./collections";
import type { ListedRow, Property } from "./common";
import type { DavElement } from "./xml";
import type { DavResponse } from "./xml-writer";
import { buildPlugins } from "@/lib/plugins/host";
import { isAppAvailable } from "@/lib/apps/availability";

/*
 * The system serves the shared WebDAV protocol (paths, auth, PROPFIND, sync tokens, the change log); what is inside a
 * collection belongs to an app. Calendar answers for `calendars` (CalDAV) and Contacts for `addressbooks` (CardDAV),
 * each through one of these, registered as `dav.areas` in the app's index.ts. An area whose app is not built or is
 * switched off answers 404, as if it did not exist.
 */

export type DavCollectionRow = { displayName: string | null; description: string | null; color: string | null; sortOrder: number | null } | undefined;

export type DavAreaAdapter = {
	area: Area;
	/** Resource names end like this (`.ics`, `.vcf`). */
	suffix: string;
	contentType: string;
	/** `<C:calendar-multiget/>` style entries of the collection's supported-report-set. */
	supportedReports: string[];
	/** Namespace and local names of the area's own REPORTs (multiget, query). */
	reportNs: string;
	reportNames: string[];
	/** The data element a client asks for (`calendar-data`) and the error it gets for a form we cannot give. */
	dataElement: string;
	dataPrecondition: { name: string; prefix: "C" | "CR" };
	/** True for a `*-data` request this server cannot honour (expansion, another media type or version). */
	unsupportedData(data: DavElement): boolean;
	/** Collection properties that only this area has. `settings` reads the stored row once, on demand. */
	collectionProperties(ctx: DavContext, settings: () => Promise<DavCollectionRow>): Property[];
	count(ctx: DavContext): Promise<number>;
	pages(ctx: DavContext): AsyncGenerator<ListedRow[]>;
	/** One resource with its body (GET), or null. */
	load(ctx: DavContext, name: string): Promise<Member | null>;
	/** One resource as PROPFIND needs it (the body may stay unloaded), or null. */
	loadMeta(ctx: DavContext, name: string): Promise<Member | null>;
	/** A multiget, this many names at a time; `found` collects the names that exist. */
	multigetSize: number;
	multiget(ctx: DavContext, names: string[], wanted: DavElement | undefined, found: Set<string>): AsyncGenerator<DavResponse[]>;
	/** calendar-query / addressbook-query. */
	query(ctx: DavContext, root: DavElement, wanted: DavElement | undefined): Promise<Response>;
	/** For sync-collection: the live rows among these object keys, and the names of hidden ones that left the collection. */
	liveNames(env: CloudflareEnv, userId: string, keys: string[]): Promise<Map<string, { name: string; updatedAt: Date }>>;
	hiddenNames(env: CloudflareEnv, userId: string, keys: string[]): Promise<Map<string, string>>;
	put(ctx: DavContext, name: string, request: Request, own: { addresses: () => Promise<string[]> }): Promise<Response>;
	remove(ctx: DavContext, name: string, request: Request): Promise<Response>;
	/** Before a read of the collection (the address book seeds itself from existing contacts). */
	beforeRead?(env: CloudflareEnv, userId: string): Promise<void>;
};

const APP_OF: Record<Area, string> = { calendars: "app-calendar", addressbooks: "app-contacts" };
const loaded = new Map<Area, DavAreaAdapter>();

/** The adapter of an area whose app is built, on and loaded by `loadDavArea`, else null. */
export const davAreaLoaded = (area: Area): DavAreaAdapter | null => loaded.get(area) ?? null;

/** Looks the area's adapter up among the built apps. Null when its app is not built or not on. Call before using the area. */
export async function loadDavArea(env: CloudflareEnv, area: Area): Promise<DavAreaAdapter | null> {
	if (!(await isAppAvailable(env, APP_OF[area]))) return null;
	const entry = buildPlugins().find((plugin) => plugin.id === APP_OF[area])?.registers?.["dav.areas"]?.find((item) => item.area === area);
	if (!entry) return null;
	let adapter = loaded.get(area);
	if (!adapter) {
		adapter = (await entry.load()) as DavAreaAdapter;
		loaded.set(area, adapter);
	}
	return adapter;
}

/** The adapter for `area`; throws when `loadDavArea` did not find one (the caller answers 404 first). */
export function davArea(area: Area): DavAreaAdapter {
	const adapter = loaded.get(area);
	if (!adapter) throw new Error(`The ${area} area is not loaded`);
	return adapter;
}
