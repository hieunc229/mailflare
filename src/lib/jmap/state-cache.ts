import { currentChangeScope } from "./changes";
import type { JmapContext } from "./types";

/**
 * Answers that depend only on stored messages, folders and mailboxes, kept in memory between requests
 * and keyed by the account's JMAP state.
 *
 * Every insert, update and delete of a message, folder or mailbox writes a change-log row through the
 * `jmap_changes_*` triggers, and the state is the newest sequence of the account's mailboxes plus its
 * access fingerprint (changes.ts). While the state stands still, a mailbox count, a query total or a
 * page of ids cannot have changed, so a client that polls an idle mailbox is answered without scanning
 * `messages` again. On D1 each of those scans is billed per row read.
 *
 * Rules that keep it correct:
 *  - the state is read before the value is loaded, so a write landing in between files the newer value
 *    under the older state, which no later request asks for;
 *  - a write method (`ctx.memo === null`) never reads or fills the cache;
 *  - entries belong to one database (tests and the self-hosted server can hold several);
 *  - entries expire after an hour. Nothing known needs it: a backup restore deletes and re-inserts through the same
 *    triggers, so its sequences only move forward. It bounds whatever the change log might one day not see;
 *  - callers must not cache what depends on other tables (attachments) or on the clock.
 *
 * It is a per-isolate cache: a cold isolate starts empty and pays for the first answer.
 */
const TTL_MS = 60 * 60_000;
const MAX_ENTRIES = 256;
const MAX_KEY_LENGTH = 2_000;

type Entry = { expires: number; value: Promise<unknown> };
const caches = new WeakMap<object, Map<string, Entry>>();

/** The stable object behind `env.DB`: a D1 read session is new on every request, the binding it wraps is not. */
function databaseOf(ctx: JmapContext): object | null {
	const env = ctx.env as { DB?: unknown; DB_PRIMARY?: unknown } | undefined;
	const database = env?.DB_PRIMARY ?? env?.DB;
	return database && typeof database === "object" ? database : null;
}

/**
 * `load()`'s answer for the account's current state. The value is shared between requests: treat it as
 * read-only. `key` names the question (method and arguments); a key too long to be worth keeping skips the cache.
 */
export async function cachedForState<T>(ctx: JmapContext, key: string, load: () => Promise<T>): Promise<T> {
	const database = databaseOf(ctx);
	if (ctx.memo === null || !database || key.length > MAX_KEY_LENGTH) return load();
	const scope = await currentChangeScope(ctx);
	if (scope.mailboxes.length === 0) return load();

	let cache = caches.get(database);
	if (!cache) caches.set(database, (cache = new Map()));
	const mailboxIds = scope.mailboxes.map((mailbox) => mailbox.id).sort().join(",");
	const fullKey = `${ctx.auth.userId}\n${scope.state}\n${mailboxIds}\n${key}`;
	const now = Date.now();
	const hit = cache.get(fullKey);
	if (hit && hit.expires > now) return hit.value as Promise<T>;

	const value = load();
	const entry: Entry = { expires: now + TTL_MS, value };
	cache.delete(fullKey);
	cache.set(fullKey, entry);
	// A failed load is retried by the next caller instead of failing it too.
	value.catch(() => {
		if (cache.get(fullKey) === entry) cache.delete(fullKey);
	});
	// Oldest first: a Map iterates in insertion order, and states only move forward.
	for (const oldest of cache.keys()) {
		if (cache.size <= MAX_ENTRIES) break;
		cache.delete(oldest);
	}
	return value;
}
