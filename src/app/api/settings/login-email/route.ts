import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getEnv } from "@/lib/cloudflare";
import { requireUser } from "@/lib/auth/cookies";
import { isPrimaryAdmin } from "@/lib/auth/admin";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { getSessionTokenFromRequestHeaders } from "@/lib/auth/session";
import { authorizeSecurityChange } from "@/lib/auth/webauthn/authorize";
import { bumpSecurityVersion } from "@/lib/auth/webauthn/grants";
import { recordAuthActivity } from "@/lib/auth/activity";
import { getStoredPrimaryDomainId } from "@/lib/domains/primary";
import { getDomainForUser } from "@/lib/domains/service";
import { authError } from "@/lib/http/auth-error";
import { applyLoginEmailChange, findLoginEmailChange } from "@/lib/profile/login-email";
import { loginEmailChangeSchema } from "@/lib/validators";

/**
 * Moves the primary admin's login email to the primary domain, after they prove it is them. The login
 * mailbox is renamed with it when no mailbox of theirs has that address yet.
 */
export async function PATCH(request: Request) {
	const env = getEnv();
	const user = await requireUser(env, request);
	if (!isPrimaryAdmin(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
	if (!hasValidSessionMutationOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
	const parsed = loginEmailChangeSchema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) return authError("invalid_request", 400);
	if (!(await authorizeSecurityChange(env, user, getSessionTokenFromRequestHeaders(request), parsed.data, "account.login_email"))) {
		return authError("verification_failed", 401);
	}

	const db = getDb(env);
	const primaryId = await getStoredPrimaryDomainId(env);
	const domain = primaryId ? await getDomainForUser(env, user.id, primaryId) : null;
	const change = domain ? (await findLoginEmailChange(env, db, user, domain.hostname)).change : null;
	// The address the user confirmed must still be the one on offer.
	if (!change || change.next !== parsed.data.email) return authError("action_conflict", 409);

	try {
		await applyLoginEmailChange(env, db, user, change);
	} catch (error) {
		console.error("applyLoginEmailChange", error);
		return NextResponse.json({ error: "Failed to change the login email" }, { status: 502 });
	}
	await bumpSecurityVersion(db, user.id);
	await recordAuthActivity(env, { action: "auth.login_email_changed", userId: user.id, request });

	return NextResponse.json({ email: change.next });
}
