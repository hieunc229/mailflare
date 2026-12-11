import { and, eq, lt } from "drizzle-orm";
import { getDb, type AppDatabase } from "@mailflare/plugin-sdk/host/db";
import { jmapQueryCache } from "@mailflare/plugin-sdk/host/db/schema";
import { isMissingTableError, isUniqueConstraintError } from "@mailflare/plugin-sdk/host/lib/database-errors";

/**
 * The stored half of the JMAP state cache (state-cache.ts): one row per question and account state in
 * `jmap_query_cache`, so an answer worked out by one isolate or server process serves every other.
 *
 * It is an optimisation and must never fail a request: a database before the migration, a refused write or an
 * unreadable row all fall back to asking the question again.
 */

/** Longer than any entry is useful: rows a newer sequence did not replace (a mailbox nobody syncs any more). */
const PRUNE_AFTER_MS = 24 * 60 * 60_000;
/** A page of 250 ids is about 20 KB of JSON. Anything far beyond that is not worth a row. */
const MAX_VALUE_LENGTH = 200_000;
/** How long a database without the table (migration not applied yet) is left alone before trying again. */
const RETRY_MISSING_TABLE_MS = 5 * 60_000;

export type StoreKey = { cacheKey: string; scope: string; seq: number };

const missingUntil = new WeakMap<object, number>();
/** The newest sequence this isolate has already cleaned up behind, per scope. */
const cleanedBelow = new Map<string, number>();

async function digest(text: string): Promise<string> {
	const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** `scope` is who is asking and what they can see; the key adds the sequence and the question. */
export async function storeKey(input: { userId: string; fingerprint: string; mailboxIds: string; seq: number; question: string }): Promise<StoreKey> {
	const scope = await digest(`${input.userId}\n${input.fingerprint}\n${input.mailboxIds}`);
	return { cacheKey: await digest(`${scope}\n${input.seq}\n${input.question}`), scope, seq: input.seq };
}

function unavailable(database: object, error: unknown): void {
	if (isMissingTableError(error)) missingUntil.set(database, Date.now() + RETRY_MISSING_TABLE_MS);
	else console.warn("JMAP query cache skipped", error);
}

/** The stored answer, or `undefined` when there is none, it is too old, or the store cannot be used. */
export async function readStored<T>(db: AppDatabase, database: object, key: StoreKey, maxAgeMs: number): Promise<{ value: T } | undefined> {
	if ((missingUntil.get(database) ?? 0) > Date.now()) return undefined;
	try {
		const [row] = await db.select({ value: jmapQueryCache.value, createdAt: jmapQueryCache.createdAt }).from(jmapQueryCache).where(eq(jmapQueryCache.cacheKey, key.cacheKey)).limit(1);
		if (!row || row.createdAt.getTime() + maxAgeMs <= Date.now()) return undefined;
		return { value: JSON.parse(row.value) as T };
	} catch (error) {
		unavailable(database, error);
		return undefined;
	}
}

/** Keeps the answer for other isolates, and drops what older sequences of the same scope left behind. */
export async function writeStored(db: AppDatabase, database: object, key: StoreKey, value: unknown): Promise<void> {
	if ((missingUntil.get(database) ?? 0) > Date.now()) return;
	const json = JSON.stringify(value);
	if (json === undefined || json.length > MAX_VALUE_LENGTH) return;
	const row = { cacheKey: key.cacheKey, scope: key.scope, seq: key.seq, value: json, createdAt: new Date() };
	try {
		try {
			await db.insert(jmapQueryCache).values(row);
		} catch (error) {
			// Another isolate answered the same question first, or an expired row is still there.
			if (!isUniqueConstraintError(error)) throw error;
			await db.update(jmapQueryCache).set({ value: row.value, createdAt: row.createdAt }).where(eq(jmapQueryCache.cacheKey, key.cacheKey));
		}
		if ((cleanedBelow.get(key.scope) ?? -1) < key.seq) {
			cleanedBelow.set(key.scope, key.seq);
			if (cleanedBelow.size > 1_000) cleanedBelow.clear();
			await db.delete(jmapQueryCache).where(and(eq(jmapQueryCache.scope, key.scope), lt(jmapQueryCache.seq, key.seq)));
		}
	} catch (error) {
		unavailable(database, error);
	}
}

/** Daily job: removes rows no newer sequence replaced. Nothing to do before the migration. */
export async function pruneJmapQueryCache(env: CloudflareEnv, now: Date = new Date()): Promise<void> {
	try {
		await getDb(env).delete(jmapQueryCache).where(lt(jmapQueryCache.createdAt, new Date(now.getTime() - PRUNE_AFTER_MS)));
	} catch (error) {
		if (!isMissingTableError(error)) throw error;
	}
}

/** Forgets what this process learned about its databases. Tests use it to stand in for a new isolate. */
export function resetStoreMemory(): void {
	cleanedBelow.clear();
}
