import { requireSessionUser } from "@/lib/api/auth";
import { getEnv } from "@/lib/cloudflare";
import { buildPlugins } from "@/lib/plugins/host";
import { getPluginStates, isEnabledIn } from "@/lib/plugins/state";

/** Which plugins the signed-in user's browser should show. */
export async function GET(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	const plugins = buildPlugins();
	const states = plugins.length ? await getPluginStates(env) : new Map();
	return Response.json({ enabled: plugins.filter((plugin) => isEnabledIn(states, plugin.id)).map((plugin) => plugin.id) }, { headers: { "Cache-Control": "no-store" } });
}
