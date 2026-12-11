import { drizzle } from "drizzle-orm/d1";
import { defineD1Connector } from "@mailflare/plugin-sdk/platform";

/**
 * The cookie carrying the D1 read-session bookmark between requests. Each response stores the newest bookmark so
 * the next request continues from it: reads can then be served by D1 read replicas while the client still observes
 * its own writes.
 */
export const D1_SESSION_COOKIE = "mf-d1-bm";

export function d1SessionBookmark(request: Request): string | undefined {
	const cookie = request.headers.get("Cookie");
	if (!cookie) return undefined;
	for (const part of cookie.split(";")) {
		const separator = part.indexOf("=");
		if (separator === -1) continue;
		if (part.slice(0, separator).trim() !== D1_SESSION_COOKIE) continue;
		const raw = part.slice(separator + 1).trim();
		if (!raw) return undefined;
		try {
			return decodeURIComponent(raw) || undefined;
		} catch {
			return raw;
		}
	}
	return undefined;
}

const isReadRequest = (request: Request) => request.method === "GET" || request.method === "HEAD";

/** Paths whose reads must be current: sign-in, single-use tokens, setup and public write endpoints. */
const PRIMARY_ONLY_PREFIXES = ["/api/auth/", "/api/setup", "/api/seed", "/api/inbound", "/api/provider-events", "/api/backups/recover", "/api/backups/restore", "/api/i/"];

/**
 * Replica reads can lag writes the client's bookmark does not cover (other devices, inbound mail, queue jobs).
 * Anything that consumes a single-use secret or has no signed-in client stays on the primary.
 */
export function shouldUseD1Session(request: Request): boolean {
	const { pathname } = new URL(request.url);
	return !PRIMARY_ONLY_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/**
 * A `withSession` handle anchored at the client's bookmark (or `first-unconstrained` on the first visit), or null
 * when the request reads the primary or this is a stand-in without sessions.
 */
export function openD1ReadSession(database: D1Database, request: Request): D1DatabaseSession | null {
	if (!shouldUseD1Session(request)) return null;
	if (!database || typeof database.withSession !== "function") return null;
	// A mutation without a bookmark starts on the primary; reads may start anywhere.
	const fallback = isReadRequest(request) ? "first-unconstrained" : "first-primary";
	return database.withSession(d1SessionBookmark(request) ?? fallback);
}

/**
 * Stores the session's newest bookmark on the client so the next request continues where this one left off.
 * `getBookmark()` is null until a query ran on the session (and missing on stand-in `env.DB` implementations), in
 * which case the response is returned untouched.
 *
 * Only mutations (and the cookie-less first visit) set the cookie: a slow read-only request finishing after a write
 * would otherwise overwrite the newer bookmark with an older one and break the read-your-writes guarantee.
 * Concurrent mutation bookmarks are ordered on the primary, so whichever lands last stays consistent.
 */
export function withD1BookmarkCookie(request: Request, response: Response, session: D1DatabaseSession | null | undefined): Response {
	if (isReadRequest(request) && d1SessionBookmark(request)) return response;
	const bookmark = typeof session?.getBookmark === "function" ? session.getBookmark() : null;
	if (!bookmark) return response;
	const copy = new Response(response.body, response);
	copy.headers.append("Set-Cookie", `${D1_SESSION_COOKIE}=${encodeURIComponent(bookmark)}; HttpOnly; SameSite=Lax; Path=/`);
	return copy;
}

export default defineD1Connector({
	name: "Cloudflare D1",
	createDrizzle: (database, schema) => drizzle(database, { schema: schema as never }),
	openReadSession: openD1ReadSession,
	withBookmarkCookie: withD1BookmarkCookie,
});
