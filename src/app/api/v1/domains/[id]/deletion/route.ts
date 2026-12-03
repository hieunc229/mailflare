import { NextResponse } from "next/server";
import { authenticateAdminApiKey } from "@/lib/api/admin-auth";
import { getEnv } from "@/lib/cloudflare";
import { cancelDomainDeletion, getDomainDeletionPreview } from "@/lib/domains/deletion";
import { deletionErrorResponse } from "@/lib/domains/deletion-response";
import { getDomainForUser } from "@/lib/domains/service";

type Params = { params: Promise<{ id: string }> };

async function authorize(request: Request, { params }: Params) {
	const env = getEnv();
	const auth = await authenticateAdminApiKey(env, request, "domains");
	if (!auth) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
	const domain = await getDomainForUser(env, auth.userId, (await params).id);
	if (!domain) return { error: NextResponse.json({ error: "Not found" }, { status: 404 }) };
	return { env, userId: auth.userId, domain };
}

export async function GET(request: Request, context: Params) {
	const auth = await authorize(request, context);
	if ("error" in auth) return auth.error;
	return NextResponse.json(await getDomainDeletionPreview(auth.env, auth.domain));
}

export async function DELETE(request: Request, context: Params) {
	const auth = await authorize(request, context);
	if ("error" in auth) return auth.error;
	try {
		await cancelDomainDeletion(auth.env, auth.domain, auth.userId);
		return NextResponse.json({ ok: true });
	} catch (error) {
		return deletionErrorResponse(error);
	}
}
