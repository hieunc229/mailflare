import { NextResponse } from "next/server";
import { canManageDomains } from "@/lib/auth/admin";
import { requireUser } from "@/lib/auth/cookies";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { getEnv } from "@/lib/cloudflare";
import { cancelDomainDeletion, getDomainDeletionPreview } from "@/lib/domains/deletion";
import { deletionErrorResponse } from "@/lib/domains/deletion-response";
import { getDomainForUser } from "@/lib/domains/service";

type Params = { params: Promise<{ id: string }> };

async function authorize(request: Request, { params }: Params) {
	const { id } = await params;
	const env = getEnv();
	const user = await requireUser(env, request);
	if (!canManageDomains(user)) return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
	const domain = await getDomainForUser(env, user.id, id);
	if (!domain) return { error: NextResponse.json({ error: "Not found" }, { status: 404 }) };
	return { env, user, domain };
}

/** The mailboxes a removal has to decide about. Changes nothing. */
export async function GET(request: Request, context: Params) {
	const auth = await authorize(request, context);
	if ("error" in auth) return auth.error;
	return NextResponse.json(await getDomainDeletionPreview(auth.env, auth.domain));
}

/** Keeps the domain: cancels a scheduled removal that has not started. */
export async function DELETE(request: Request, context: Params) {
	if (!hasValidSessionMutationOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
	const auth = await authorize(request, context);
	if ("error" in auth) return auth.error;
	try {
		await cancelDomainDeletion(auth.env, auth.domain, auth.user.id);
		return NextResponse.json({ ok: true });
	} catch (error) {
		return deletionErrorResponse(error);
	}
}
