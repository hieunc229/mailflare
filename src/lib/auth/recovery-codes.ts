import { and, eq, gt, inArray, isNull, like, lt, notLike, or } from "drizzle-orm";
import { getDb } from "@/db";
import { mfaRecoveryCodes } from "@/db/schema";
import { hashSessionToken } from "@/lib/auth/session";

/** A newer reset won the race; the caller's codes were discarded and nothing changed for the user. */
export class RecoveryCodesSupersededError extends Error {
	constructor() {
		super("Recovery codes were reset by another request. Try again.");
		this.name = "RecoveryCodesSupersededError";
	}
}

const CODE_COUNT = 8;
/** No 0/O/1/I/L, so a code read off paper cannot be mistyped. */
const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

function generateCode(): string {
	const bytes = new Uint8Array(10);
	crypto.getRandomValues(bytes);
	const chars = Array.from(bytes, (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]);
	return `${chars.slice(0, 5).join("")}-${chars.slice(5).join("")}`;
}

export function normalizeRecoveryCode(code: string): string {
	return code.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Ids of an issued set sort by `rcs_<time><random>_<n>`, so the newest set of a user is the one with the greatest id. */
const SET_ID_PREFIX = "rcs";
let lastSetTime = 0;

function newSetKey(): string {
	// Strictly increasing in this isolate, so a reset that follows another can never sort before it.
	lastSetTime = Math.max(Date.now(), lastSetTime + 1);
	const random = crypto.getRandomValues(new Uint8Array(8));
	return String(lastSetTime).padStart(15, "0") + Array.from(random, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Replace the user's codes with a fresh set and return them in the clear, once.
 *
 * Two overlapping resets can interleave their statements (each deleting the set the other just inserted), and a
 * transaction would not help: on READ COMMITTED drivers neither sees the other's uncommitted rows. So these are three
 * plain autocommit statements, in this order, with no lock: insert the set, delete every older one, then delete
 * ourselves if a newer one exists. The newest set (greatest id) always wins and every step is safe in any order. If the
 * newer set was inserted after that check, its own delete removes this set. Either way exactly the newest set is left,
 * on every driver. The insert goes first so a failure leaves the old codes in place.
 */
export async function issueRecoveryCodes(env: CloudflareEnv, userId: string): Promise<string[]> {
	const db = getDb(env);
	const codes = Array.from({ length: CODE_COUNT }, generateCode);
	const key = newSetKey();
	const rows = await Promise.all(
		codes.map(async (code, index) => ({ id: `${SET_ID_PREFIX}_${key}_${index}`, userId, codeHash: await hashSessionToken(normalizeRecoveryCode(code)) })),
	);
	const ids = rows.map((row) => row.id);
	const ofUser = eq(mfaRecoveryCodes.userId, userId);
	const dropOwnSet = () => db.delete(mfaRecoveryCodes).where(inArray(mfaRecoveryCodes.id, ids));
	try {
		await db.insert(mfaRecoveryCodes).values(rows);
	} catch (error) {
		// The insert may have landed without its response; drop it so the previous set stays the only valid one.
		try { await dropOwnSet(); } catch { /* the original error is the one to report */ }
		throw error;
	}
	// Older sets, and every code issued before sets had ordered ids. If this fails, the delete may still have run and
	// lost only its response, so dropping our set could leave the user with none: rethrow and leave the rows alone.
	// A delete that really did not run leaves two valid sets until the retry, whose delete removes the older one.
	await db.delete(mfaRecoveryCodes).where(and(ofUser, or(notLike(mfaRecoveryCodes.id, `${SET_ID_PREFIX}%`), lt(mfaRecoveryCodes.id, ids[0]))));
	const [newer] = await db
		.select({ id: mfaRecoveryCodes.id })
		.from(mfaRecoveryCodes)
		.where(and(ofUser, like(mfaRecoveryCodes.id, `${SET_ID_PREFIX}%`), gt(mfaRecoveryCodes.id, ids[ids.length - 1])))
		.limit(1);
	if (newer) {
		await dropOwnSet();
		throw new RecoveryCodesSupersededError();
	}
	return codes;
}

/** Burn a code if it is one of the user's unused ones. */
export async function consumeRecoveryCode(env: CloudflareEnv, userId: string, code: string): Promise<boolean> {
	const db = getDb(env);
	const codeHash = await hashSessionToken(normalizeRecoveryCode(code));
	const [row] = await db
		.select({ id: mfaRecoveryCodes.id })
		.from(mfaRecoveryCodes)
		.where(and(eq(mfaRecoveryCodes.userId, userId), eq(mfaRecoveryCodes.codeHash, codeHash), isNull(mfaRecoveryCodes.usedAt)))
		.limit(1);
	if (!row) return false;
	const used = await db
		.update(mfaRecoveryCodes)
		.set({ usedAt: new Date() })
		.where(and(eq(mfaRecoveryCodes.id, row.id), isNull(mfaRecoveryCodes.usedAt)))
		.returning({ id: mfaRecoveryCodes.id });
	return used.length > 0;
}

export async function countUnusedRecoveryCodes(env: CloudflareEnv, userId: string): Promise<number> {
	const db = getDb(env);
	const rows = await db
		.select({ id: mfaRecoveryCodes.id })
		.from(mfaRecoveryCodes)
		.where(and(eq(mfaRecoveryCodes.userId, userId), isNull(mfaRecoveryCodes.usedAt)));
	return rows.length;
}
