import { resolveAlias } from "@/lib/plugins/alias";
import { getPluginStates } from "@/lib/plugins/state";
import { buildPlugins } from "@/lib/plugins/host";
import { catalog } from "@/lib/plugins/sync";
import { isAppOn, visibleApps, type MenuApp } from "./availability-utils";

const builtIds = () => new Set(buildPlugins().map((plugin) => plugin.id));

/** Whether an app is in this build, on or off. Its admin settings answer from here, so a provider can be chosen before the app is switched on. */
export function isAppBuilt(appId: string): boolean {
	return builtIds().has(resolveAlias(appId));
}

/** Whether an app is in this build, switched on, and has everything it requires. The one check behind routes, tools and jobs. */
export async function isAppAvailable(env: CloudflareEnv, appId: string): Promise<boolean> {
	return isAppOn(catalog.available, builtIds(), await getPluginStates(env), resolveAlias(appId));
}

/** The apps one account can open, from the account's own switches and what the installation has on. */
export async function getVisibleApps(env: CloudflareEnv, user: { calendarEnabled?: boolean | null; driveEnabled?: boolean | null }): Promise<MenuApp[]> {
	return visibleApps(catalog.available, builtIds(), await getPluginStates(env), user);
}
