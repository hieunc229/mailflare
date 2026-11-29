import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getEnv } from "@/lib/cloudflare";
import { requireUser } from "@/lib/auth/cookies";
import { isPrimaryAdmin } from "@/lib/auth/admin";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { getDomainForUser } from "@/lib/domains/service";
import { setPrimaryDomain } from "@/lib/domains/primary";
import { isDomainPendingDeletion } from "@/lib/domains/deletion";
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

	const { change, blocked } = await findLoginEmailChange(env, getDb(env), user, domain.hostname);
	const current = user.email.toLowerCase();
	return NextResponse.json({
		loginEmail: change ? { current: change.current, next: change.next, renamesMailbox: !!change.rename } : null,
		// Set when the login email has to stay.
		blocked: blocked ? { reason: blocked, current, next: `${current.split("@")[0]}@${domain.hostname}` } : null,
	});
}

/** Makes a domain the installation's primary one. */
export async function PUT(request: Request, context: Params) {
	if (!hasValidSessionMutationOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
	const auth = await authorize(request, context);
	if ("error" in auth) return auth.error;

	if (await isDomainPendingDeletion(auth.env, auth.domain.id)) {
		return NextResponse.json({ error: "This domain is scheduled for removal" }, { status: 409 });
	}

	try {
		await setPrimaryDomain(auth.env, auth.domain.id);
	} catch (error) {
		if (!isMissingTableError(error)) throw error;
		return NextResponse.json({ error: "Apply the pending database migration in Admin settings first" }, { status: 409 });
	}
	return NextResponse.json({ ok: true });
}
