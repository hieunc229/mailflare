import { z } from "zod";
import { requireSessionUser } from "@/lib/api/auth";
import { isPrimaryAdmin } from "@/lib/auth/admin";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { getEnv } from "@/lib/cloudflare";
import { isMissingTableError } from "@/lib/database-errors";
import { listBuildPlugins, PluginChangeError, setPluginEnabled } from "@/lib/plugins/admin";

const schema = z.object({ id: z.string().min(1).max(60), enabled: z.boolean() });

async function authorize(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return { env, error: auth.error } as const;
	if (!isPrimaryAdmin(auth.user)) return { env, error: Response.json({ error: "Only the primary administrator can manage plugins" }, { status: 403 }) } as const;
	return { env, error: null, user: auth.user } as const;
}

export async function GET(request: Request) {
	const access = await authorize(request);
	if (access.error) return access.error;
	return Response.json({ plugins: await listBuildPlugins(access.env) }, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request: Request) {
	const access = await authorize(request);
	if (access.error) return access.error;
	if (!hasValidSessionMutationOrigin(request)) return Response.json({ error: "Invalid origin" }, { status: 403 });
	const parsed = schema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) return Response.json({ error: "id and enabled are required" }, { status: 400 });
	try {
		await setPluginEnabled(access.env, { userId: access.user.id, surface: "admin" }, parsed.data.id, parsed.data.enabled);
	} catch (error) {
		if (error instanceof PluginChangeError) return Response.json({ error: error.message }, { status: error.status });
		if (isMissingTableError(error)) return Response.json({ error: "Apply pending database migrations first", code: "MIGRATION_REQUIRED" }, { status: 409 });
		throw error;
	}
	return Response.json({ plugins: await listBuildPlugins(access.env) });
}
