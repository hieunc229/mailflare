import { requireSessionUser } from "@/lib/api/auth";
import { isPrimaryAdmin } from "@/lib/auth/admin";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { getEnv } from "@/lib/cloudflare";
import { getSystemOverview } from "@/lib/system/overview";

async function authorize(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return { env, error: auth.error } as const;
	if (!isPrimaryAdmin(auth.user)) return { env, error: Response.json({ error: "Only the primary administrator can see the system page" }, { status: 403 }) } as const;
	return { env, error: null } as const;
}

/** The check page: status, versions and compatibility of the system, every app and every plugin. */
export async function GET(request: Request) {
	const access = await authorize(request);
	if (access.error) return access.error;
	return Response.json(await getSystemOverview(access.env), { headers: { "Cache-Control": "no-store" } });
}

/** Looks up newer versions upstream (the only call that leaves the installation), then answers like GET. */
export async function POST(request: Request) {
	const access = await authorize(request);
	if (access.error) return access.error;
	if (!hasValidSessionMutationOrigin(request)) return Response.json({ error: "Invalid origin" }, { status: 403 });
	return Response.json(await getSystemOverview(access.env, { refresh: true }), { headers: { "Cache-Control": "no-store" } });
}
