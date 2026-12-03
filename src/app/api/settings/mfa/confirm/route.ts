import { NextResponse } from "next/server";
import { getEnv } from "@/lib/cloudflare";
import { requireSessionUser } from "@/lib/api/auth";
import { readJsonBody } from "@/lib/http/request";
import { getDb } from "@/db";
import { getSessionTokenFromRequestHeaders } from "@/lib/auth/session";
import { confirmMfaEnrollment } from "@/lib/auth/mfa";
import { RecoveryCodesSupersededError } from "@/lib/auth/recovery-codes";
import { mfaConfirmSchema } from "@/lib/validators";
import { bumpSecurityVersion } from "@/lib/auth/webauthn/grants";
import { authError } from "@/lib/http/auth-error";

/** Proves the authenticator has the secret; turns MFA on and returns recovery codes once. */
export async function POST(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return authError("session_expired", 401);
	const parsed = mfaConfirmSchema.safeParse(await readJsonBody(request, 16 * 1024).catch(() => null));
	if (!parsed.success) return authError("code_mismatch", 400);
	let result: Awaited<ReturnType<typeof confirmMfaEnrollment>>;
	try {
		result = await confirmMfaEnrollment(env, auth.user, parsed.data.code, getSessionTokenFromRequestHeaders(request));
	} catch (error) {
		// Codes are issued before TOTP is enabled, so nothing changed and the user can retry.
		if (error instanceof RecoveryCodesSupersededError) return authError("recovery_codes_superseded", 409);
		throw error;
	}
	if (!result.ok) {
		if (result.reason === "already_on") return authError("mfa_already_on", 409);
		if (result.reason === "enrollment_changed") return authError("mfa_enrollment_changed", 409);
		return authError("code_mismatch", 400);
	}
	await bumpSecurityVersion(getDb(env), auth.user.id);
	return NextResponse.json({ ok: true, recoveryCodes: result.recoveryCodes }, { headers: { "Cache-Control": "no-store" } });
}
