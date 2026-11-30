import { requireSessionUser } from "@/lib/api/auth";
import { getEnv } from "@/lib/cloudflare";
import { buildPlugins } from "@/lib/plugins/host";
import { getPluginStates } from "@/lib/plugins/state";

/** Which plugins the signed-in user's browser should show. */
export async function GET(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	const plugins = buildPlugins();
	const states = plugins.length ? await getPluginStates(env) : new Map<string, { enabled: boolean }>();
	return Response.json({ enabled: plugins.filter((plugin) => states.get(plugin.id)?.enabled ?? true).map((plugin) => plugin.id) }, { headers: { "Cache-Control": "no-store" } });
}
