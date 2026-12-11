import { authenticateAdminApiKey } from "@/lib/api/admin-auth";
import { isPrimaryAdmin } from "@/lib/auth/admin";
import type { SessionUser } from "@/lib/auth/types";
import { getEnv } from "@/lib/cloudflare";
import { changePlugin, getPluginOverview } from "@/lib/plugins/admin";
import { pluginChangeSchema } from "@/lib/plugins/change-request";
import { pluginChangeFailure } from "@/lib/plugins/change-response";

async function authorize(request: Request) {
	const env = getEnv();
	const auth = await authenticateAdminApiKey(env, request, "plugins");
	if (!auth) return { env, auth: null, error: Response.json({ error: "Unauthorized" }, { status: 401 }) } as const;
	if (!isPrimaryAdmin(auth.user as unknown as SessionUser)) return { env, auth: null, error: Response.json({ error: "Only the primary administrator can manage plugins" }, { status: 403 }) } as const;
	return { env, auth, error: null } as const;
}

/** The plugin catalog, what this build has, and the state of the next rebuild. */
export async function GET(request: Request) {
	const access = await authorize(request);
	if (access.error) return access.error;
	return Response.json(await getPluginOverview(access.env));
}

/** `{ id, action: "install" | "remove" | "enable" | "disable" }`. Removing keeps the plugin's data. */
export async function POST(request: Request) {
	const access = await authorize(request);
	if (access.error) return access.error;
	const parsed = pluginChangeSchema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) return Response.json({ error: "id and action are required" }, { status: 400 });
	try {
		return Response.json(await changePlugin(access.env, { userId: access.auth.userId, surface: "api", keyId: access.auth.keyId }, parsed.data.id, parsed.data.action));
	} catch (error) {
		return pluginChangeFailure(error);
	}
}
