import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getEnv } from "@/lib/cloudflare";
import { requireUser } from "@/lib/auth/cookies";
import { isPrimaryAdmin } from "@/lib/auth/admin";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { getDomainForUser } from "@/lib/domains/service";
import { setPrimaryDomain } from "@/lib/domains/primary";
import { isMissingTableError } from "@/lib/database-errors";
import { findLoginEmailChange } from "@/lib/profile/login-email";

type Params = { params: Promise<{ id: string }> };

/** The domain, when this request may make it the primary one. */
async function authorize(request: Request, { params }: Params) {
	const { id } = await params;
	const env = getEnv();
	const user = await requireUser(env, request);
	if (!isPrimaryAdmin(user)) return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
	const domain = await getDomainForUser(env, user.id, id);
	if (!domain) return { error: NextResponse.json({ error: "Not found" }, { status: 404 }) };
	return { env, user, domain };
}

/** Which login email the admin could move to if this domain became primary. Changes nothing. */
export async function GET(request: Request, context: Params) {
	const auth = await authorize(request, context);
	if ("error" in auth) return auth.error;
	const { env, user, domain } = auth;

	const change = await findLoginEmailChange(getDb(env), user, domain.hostname);
	const [localPart, currentHost] = user.email.toLowerCase().split("@");
	return NextResponse.json({
		loginEmail: change ? { current: change.current, next: change.next } : null,
		// Set when the login email has to stay because no mailbox of theirs receives the new address.
		missingAddress: !change && currentHost !== domain.hostname ? `${localPart}@${domain.hostname}` : null,
	});
}

/** Makes a domain the installation's primary one. */
export async function PUT(request: Request, context: Params) {
	if (!hasValidSessionMutationOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
	const auth = await authorize(request, context);
	if ("error" in auth) return auth.error;

	try {
		await setPrimaryDomain(auth.env, auth.domain.id);
	} catch (error) {
		if (!isMissingTableError(error)) throw error;
		return NextResponse.json({ error: "Apply the pending database migration in Admin settings first" }, { status: 409 });
	}
	return NextResponse.json({ ok: true });
}
