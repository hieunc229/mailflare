import { createPluginStorage } from "@/lib/plugins/storage";
import { videoProviders } from "@/plugins/generated-video";

const store = (env: CloudflareEnv) => createPluginStorage(env, "app-calls");

/** The video provider an admin chose in Admin → System → Calls; null until one is chosen. */
export async function getChosenVideoProvider(env: CloudflareEnv): Promise<string | null> {
	try {
		return (await store(env).get<{ provider: string | null }>("settings", "provider"))?.data.provider ?? null;
	} catch {
		// Before the plugin tables exist nothing has been chosen.
		return null;
	}
}

export async function setChosenVideoProvider(env: CloudflareEnv, provider: string | null): Promise<void> {
	await store(env).put("settings", "provider", { provider });
}

/** The providers in this build, for the settings page. */
export function listVideoProviders(): { provider: string; name: string; pluginId: string | null }[] {
	return videoProviders.map(({ provider, name, pluginId }) => ({ provider, name, pluginId: pluginId ?? null }));
}
