import { requireSessionUser } from "@/lib/api/auth";
import { getVisibleApps } from "@/lib/apps/availability";
import { activePlugins } from "@/lib/apps/registers";
import { getEnv } from "@/lib/cloudflare";

/** The number each app reports for this account, by app id. Kept apart from the app list so icons never wait for it. */
export async function GET(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	const open = new Set((await getVisibleApps(env, auth.user)).map((app) => app.id));
	const plugins = (await activePlugins(env, (plugin) => !!plugin.registers?.["app.badge"])).filter((plugin) => open.has(plugin.id));
	const badges: Record<string, number> = {};
	// One app failing leaves only its own badge out.
	await Promise.all(plugins.map(async (plugin) => {
		try {
			badges[plugin.id] = await plugin.registers!["app.badge"]!({ env, user: auth.user });
		} catch (error) {
			console.error(`Badge of ${plugin.id} failed`, error);
		}
	}));
	return Response.json({ badges }, { headers: { "Cache-Control": "no-store" } });
}
