import { resolveAlias } from "@/lib/plugins/alias";
import { catalog } from "@/lib/plugins/sync";
import { getVisibleApps } from "./availability";
import { landingPath } from "./landing-utils";

/** The landing page for one account, from the apps it can open. Falls back to the inbox when the check fails, as before. */
export async function getLandingPath(env: CloudflareEnv, user: { calendarEnabled?: boolean | null; driveEnabled?: boolean | null }): Promise<string> {
	try {
		return landingPath(await getVisibleApps(env, user), catalog.entry, resolveAlias);
	} catch {
		return "/inbox";
	}
}
