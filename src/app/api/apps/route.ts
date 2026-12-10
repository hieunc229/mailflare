import { requireSessionUser } from "@/lib/api/auth";
import { getVisibleApps } from "@/lib/apps/availability";
import { getEnv } from "@/lib/cloudflare";

/** The apps this account can open: what the installation has on, narrowed by the account's own switches. */
export async function GET(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	const apps = await getVisibleApps(env, auth.user);
	return Response.json({ apps }, { headers: { "Cache-Control": "no-store" } });
}
