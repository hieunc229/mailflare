import { requireSessionUser } from "@/lib/api/auth";
import { isPrimaryAdmin } from "@/lib/auth/admin";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { getEnv } from "@/lib/cloudflare";
import { changePlugin, getPluginOverview } from "@/lib/plugins/admin";
import { pluginChangeSchema } from "@/lib/plugins/change-request";
import { pluginChangeFailure } from "@/lib/plugins/change-response";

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
	return Response.json(await getPluginOverview(access.env), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
	const access = await authorize(request);
	if (access.error) return access.error;
	if (!hasValidSessionMutationOrigin(request)) return Response.json({ error: "Invalid origin" }, { status: 403 });
	const parsed = pluginChangeSchema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) return Response.json({ error: "id and action are required" }, { status: 400 });
	try {
		return Response.json(await changePlugin(access.env, { userId: access.user.id, surface: "admin" }, parsed.data.id, parsed.data.action, { keepData: parsed.data.keepData }));
	} catch (error) {
		return pluginChangeFailure(error);
	}
}
