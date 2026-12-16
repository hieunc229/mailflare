/**
 * Finding an app's screen or handler from an address, for the general page and API entries (`src/app/(apps)/[...path]`
 * and `src/app/api/[...path]`). Patterns are written like Next folders: `notes`, `notes/[id]`, `notes/[...rest]`.
 * Pure, so it runs in the browser, on the server and in tests.
 */

export type Params = Record<string, string | string[]>;

/** What the general page entry needs to know about an app: the address prefixes it claims. */
export type AppClaims = { id: string; paths: string[] };

export const splitPath = (path: string): string[] => path.split("/").filter(Boolean);

const decode = (value: string): string => {
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
};

/** Per segment: 3 fixed text, 2 one value, 1 the rest. A pattern with higher ranks first is the more specific one. */
type Rank = number[];

/** The values a pattern takes from an address, or null when it does not fit. */
export function matchPattern(pattern: string, path: string): { params: Params; rank: Rank } | null {
	const parts = splitPath(pattern);
	const segments = splitPath(path);
	const params: Params = {};
	const rank: Rank = [];
	for (const [index, part] of parts.entries()) {
		const optionalRest = /^\[\[\.\.\.(\w+)\]\]$/.exec(part);
		const rest = /^\[\.\.\.(\w+)\]$/.exec(part);
		if (optionalRest || rest) {
			if (index !== parts.length - 1) return null;
			const values = segments.slice(index);
			if (rest && !values.length) return null;
			if (optionalRest && !values.length) {
				rank.push(1);
				return { params, rank };
			}
			params[(optionalRest ?? rest)![1]] = values.map(decode);
			rank.push(1);
			return { params, rank };
		}
		if (index >= segments.length) return null;
		const dynamic = /^\[(\w+)\]$/.exec(part);
		if (dynamic) {
			params[dynamic[1]] = decode(segments[index]);
			rank.push(2);
		} else if (part === segments[index]) rank.push(3);
		else return null;
	}
	return parts.length === segments.length ? { params, rank } : null;
}

function moreSpecific(a: Rank, b: Rank): boolean {
	for (let index = 0; index < Math.max(a.length, b.length); index++) {
		const left = a[index] ?? 0;
		const right = b[index] ?? 0;
		if (left !== right) return left > right;
	}
	return false;
}

/** The best fitting pattern of a list, with the values it takes. */
export function bestMatch(patterns: readonly string[], path: string): { pattern: string; params: Params } | null {
	let best: { pattern: string; params: Params; rank: Rank } | null = null;
	for (const pattern of patterns) {
		const match = matchPattern(pattern, path);
		if (match && (!best || moreSpecific(match.rank, best.rank))) best = { pattern, ...match };
	}
	return best ? { pattern: best.pattern, params: best.params } : null;
}

/** Whether `prefix` is `path` or a folder above it, segment by segment (so "/book" does not own "/booking"). */
export function isUnder(prefix: string, path: string): boolean {
	const head = splitPath(prefix);
	const segments = splitPath(path);
	return head.length <= segments.length && head.every((part, index) => part === segments[index]);
}

/** Names that are not screens: the frame around an app's screens and its admin settings screen. */
const NOT_A_PAGE = new Set(["layout", "settings"]);

/**
 * The app that claims an address and the screen it provides there. `screens` lists the keys of each app's `pages`
 * export; a key is the address pattern without its leading slash (`notes`, `notes/[id]`).
 */
export function matchAppPage(apps: readonly AppClaims[], screens: Record<string, readonly string[]>, pathname: string): { app: string; key: string; params: Params } | null {
	let owner: AppClaims | null = null;
	let length = -1;
	for (const app of apps) {
		for (const path of app.paths) {
			const size = splitPath(path).length;
			if (isUnder(path, pathname) && size > length) {
				owner = app;
				length = size;
			}
		}
	}
	if (!owner) return null;
	const found = bestMatch((screens[owner.id] ?? []).filter((key) => !NOT_A_PAGE.has(key)), pathname);
	return found ? { app: owner.id, key: found.pattern, params: found.params } : null;
}

/**
 * The handler of an API address: `keys` lists, per app, the paths its handlers answer under /api, and `claims` the
 * folders it owns. A handler outside its app's folders is never served.
 */
export function matchAppRoute(keys: Record<string, readonly string[]>, claims: Record<string, readonly string[]>, segments: readonly string[]): { app: string; key: string; params: Params } | null {
	const path = segments.join("/");
	let best: { app: string; pattern: string; params: Params; rank: Rank } | null = null;
	for (const [app, patterns] of Object.entries(keys)) {
		const owned = patterns.filter((pattern) => (claims[app] ?? []).some((claim) => isUnder(claim, pattern)));
		for (const pattern of owned) {
			const match = matchPattern(pattern, path);
			if (match && (!best || moreSpecific(match.rank, best.rank))) best = { app, pattern, ...match };
		}
	}
	return best ? { app: best.app, key: best.pattern, params: best.params } : null;
}
