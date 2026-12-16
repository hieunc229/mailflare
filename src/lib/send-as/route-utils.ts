import { NextResponse } from "next/server";
import { requireSessionUser } from "@/lib/api/auth";
import { canManageDomains } from "@/lib/auth/admin";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { getEnv } from "@/lib/cloudflare";
import { isMissingColumnError, isMissingTableError, isUniqueConstraintError } from "@/lib/database-errors";
import { getSendAsSettings, SendAsError } from "./service";

/** Verifying costs mail and SMTP connections, so each user gets a few tries a minute (when a limiter is bound). */
async function allowAttempt(env: CloudflareEnv, userId: string): Promise<boolean> {
	const limiter = env.LOGIN_RATE_LIMIT;
	if (!limiter) return true;
	try {
		return (await limiter.limit({ key: `send-as:${userId}` })).success;
	} catch (error) {
		console.warn("Send-as rate limiter unavailable", error);
		return true;
	}
}

/** Signed-in user, same-origin write and, for a write, the rate limit; run the handler and map its errors. */
export async function sendAsRoute(
	request: Request,
	options: { write?: boolean; limit?: boolean; needsEnabled?: boolean },
	handler: (context: { env: CloudflareEnv; userId: string; canDns: boolean }) => Promise<Response>,
): Promise<Response> {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	if (options.write && !hasValidSessionMutationOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
	try {
		if (options.needsEnabled && !(await getSendAsSettings(env)).enabled) return NextResponse.json({ error: "Send as is turned off" }, { status: 403 });
		if (options.limit && !(await allowAttempt(env, auth.user.id))) return NextResponse.json({ error: "Too many tries. Wait a minute." }, { status: 429 });
		return await handler({ env, userId: auth.user.id, canDns: canManageDomains(auth.user) });
	} catch (error) {
		if (error instanceof SendAsError) return NextResponse.json({ error: error.message }, { status: error.status });
		// Two quick requests can both pass the "already added" check; the unique index then decides.
		if (isUniqueConstraintError(error)) return NextResponse.json({ error: "This address is already added" }, { status: 409 });
		if (isMissingTableError(error) || isMissingColumnError(error)) return NextResponse.json({ error: "Apply pending database migrations first.", code: "MIGRATION_REQUIRED" }, { status: 409 });
		console.error("Send as failed", error);
		// Any other failure (a provider refusing, a domain that cannot be set up, an SMTP server) says what happened,
		// in its own words. Only a raw database error is held back, since it carries the SQL.
		const message = error instanceof Error ? error.message.trim() : "";
		const isDatabaseError = /^Failed query|\bSQLITE_|\bsqlite\b|syntax error|violates|\bsql\b/i.test(message);
		if (message && !isDatabaseError) return NextResponse.json({ error: message.slice(0, 500) }, { status: 502 });
		return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
	}
}
