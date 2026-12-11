import { and, eq, gt, isNotNull, ne } from "drizzle-orm";
import { newId } from "@/lib/ids";
import { getDb } from "@/db";
import { agentSendApprovals, apiKeys, sessions, users } from "@/db/schema";

export const SESSION_COOKIE = "ep_session";
const SESSION_DAYS = 30;

export function generateSessionToken(): string {
	return newId("sess");
}

export async function hashSessionToken(token: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
	return Array.from(new Uint8Array(digest))
		.map((byte) => byte.toString(16).padStart(2, "0"))
		.join("");
}

export async function createSession(env: CloudflareEnv, userId: string): Promise<string> {
	const db = getDb(env);
	const token = generateSessionToken();
	const tokenHash = await hashSessionToken(token);
	const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);

	await db.insert(sessions).values({
		id: newId(),
		userId,
		tokenHash,
		expiresAt,
	});
	await db.update(users).set({ lastSignInAt: new Date() }).where(eq(users.id, userId));

	return token;
}

export async function getUserFromSession(
	env: CloudflareEnv,
	token: string | undefined,
): Promise<typeof users.$inferSelect | null> {
	if (!token) return null;
	// Read the session and current account together on the primary so revocation and
	// account changes are visible immediately.
	const db = getDb({ DB: env.DB_PRIMARY ?? env.DB });
	const tokenHash = await hashSessionToken(token);
	const [result] = await db.select({ user: users })
		.from(sessions)
		.innerJoin(users, eq(users.id, sessions.userId))
		.where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())))
		.limit(1);
	return result?.user ?? null;
}

/** The account and session id a realtime socket is opened with, in one read of the primary. */
export async function getUserAndSessionId(
	env: CloudflareEnv,
	token: string | undefined,
): Promise<{ user: typeof users.$inferSelect; sessionId: string } | null> {
	if (!token) return null;
	// Authentication always reads the primary: a read-replica session could still honor a
	// session another device just revoked — no bookmark covers other clients' writes.
	const db = getDb({ DB: env.DB_PRIMARY ?? env.DB });
	const tokenHash = await hashSessionToken(token);
	const [result] = await db.select({ user: users, sessionId: sessions.id })
		.from(sessions)
		.innerJoin(users, eq(users.id, sessions.userId))
		.where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())))
		.limit(1);
	return result ?? null;
}

export async function getSessionFromToken(
	env: CloudflareEnv,
	token: string | undefined,
): Promise<typeof sessions.$inferSelect | null> {
	if (!token) return null;
	// Authentication always reads the primary: a read-replica session could still honor a
	// session another device just revoked — no bookmark covers other clients' writes.
	const db = getDb({ DB: env.DB_PRIMARY ?? env.DB });
	const tokenHash = await hashSessionToken(token);
	const [session] = await db
		.select()
		.from(sessions)
		.where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())))
		.limit(1);
	return session ?? null;
}

export async function deleteSession(env: CloudflareEnv, token: string): Promise<void> {
	const db = getDb(env);
	const tokenHash = await hashSessionToken(token);
	await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
}

/**
 * Deletes every key the user holds (API, MCP, admin, device and app passwords) and cancels the sends those
 * keys were waiting to have approved. A key outlives the sign-in that made it, so a security change ends it.
 */
export async function revokeAllUserKeys(env: CloudflareEnv, userId: string): Promise<void> {
	const db = getDb(env);
	await db.update(agentSendApprovals).set({ status: "cancelled" }).where(and(eq(agentSendApprovals.userId, userId), eq(agentSendApprovals.status, "pending"), isNotNull(agentSendApprovals.requestKeyId)));
	await db.delete(apiKeys).where(eq(apiKeys.userId, userId));
}

/**
 * Signs the user out everywhere: every session (but `keepToken`'s) and every key, so a password change or
 * reset, or switching on a second step, also disconnects apps and scripts.
 */
export async function deleteUserSessions(env: CloudflareEnv, userId: string, keepToken?: string): Promise<void> {
	const db = getDb(env);
	await revokeAllUserKeys(env, userId);
	if (keepToken) {
		const keepHash = await hashSessionToken(keepToken);
		await db.delete(sessions).where(and(eq(sessions.userId, userId), ne(sessions.tokenHash, keepHash)));
		return;
	}
	await db.delete(sessions).where(eq(sessions.userId, userId));
}

/** The session token a request carries, from the Bearer header or the cookie. */
export function getSessionTokenFromRequestHeaders(request: Request): string | undefined {
	const authorization = request.headers.get("Authorization");
	if (authorization?.startsWith("Bearer ")) return authorization.slice(7).trim() || undefined;
	const cookie = request.headers.get("Cookie") ?? "";
	const match = cookie.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`));
	try {
		return match ? decodeURIComponent(match[1]) : undefined;
	} catch {
		return undefined;
	}
}
