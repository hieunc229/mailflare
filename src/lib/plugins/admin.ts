import { newId } from "@/lib/ids";
import { getDb } from "@/db";
import { auditLogs } from "@/db/schema";
import { buildPlugins, runLifecycleHook } from "./host";
import { getPluginStates, savePluginState } from "./state";
import type { PluginOverview } from "./list-types";
import { removalBlocker, wantedPlugins } from "./list-utils";
import { createRateLimiter } from "./routes-utils";
import { catalog, getSyncStatus, pluginChoices } from "./sync";
import { detectUsage } from "./usage";

/** Every plugin this release knows, with what this build, the installation and the admin say about it. */
export async function getPluginOverview(env: CloudflareEnv): Promise<PluginOverview> {
	const states = await getPluginStates(env);
	const usage = await detectUsage(env, catalog.available);
	const wanted = wantedPlugins(catalog.available, usage, await pluginChoices(env));
	const built = new Map(buildPlugins().map((plugin) => [plugin.id, plugin]));
	return {
		buildId: catalog.buildId,
		sync: await getSyncStatus(env),
		plugins: catalog.available.map((plugin) => {
			const state = states.get(plugin.id);
			const choice = state?.choice ?? null;
			const inBuild = built.has(plugin.id);
			return {
				...plugin,
				inBuild,
				enabled: inBuild && (state?.enabled ?? true),
				used: usage.get(plugin.id)?.used ?? false,
				usedBecause: usage.get(plugin.id)?.reason ?? null,
				choice,
				// An unused plugin that is merely still in the build is not a problem to report.
				needsRedeploy: inBuild ? choice === "remove" && !wanted.includes(plugin.id) : wanted.includes(plugin.id),
				removalBlockedBy: removalBlocker(plugin.id, catalog.available, usage, wanted),
				settingsSchema: Object.fromEntries(Object.entries(built.get(plugin.id)?.settingsSchema ?? {}).map(([name, field]) => [name, { type: field.type, label: field.label }])),
			};
		}),
	};
}

export async function auditPluginChange(env: CloudflareEnv, userId: string, action: string, metadata: Record<string, unknown>): Promise<void> {
	await getDb(env).insert(auditLogs).values({ id: newId("audit"), actorUserId: userId, action: `plugin.${action}`, metadata: JSON.stringify(metadata) });
}

export class PluginChangeError extends Error {
	constructor(message: string, readonly status: 400 | 404 | 409 | 429) {
		super(message);
	}
}

/** Switches a plugin on or off without rebuilding. Plugins that others require stay on. */
export async function setPluginEnabled(env: CloudflareEnv, actor: { userId: string; surface: string }, id: string, enabled: boolean): Promise<void> {
	const plugin = buildPlugins().find((candidate) => candidate.id === id);
	if (!plugin) throw new PluginChangeError("This plugin is not in the current build", 404);
	const states = await getPluginStates(env);
	const isOn = (pluginId: string) => states.get(pluginId)?.enabled ?? true;
	if (!enabled) {
		// A connector is either in the build or not; switching one off would only break what uses it.
		if (catalog.available.some((entry) => entry.id === id && entry.kind !== "feature")) throw new PluginChangeError("Connectors cannot be turned off; remove one that is not in use", 409);
		const dependent = buildPlugins().find((other) => other.requires?.includes(id) && isOn(other.id));
		if (dependent) throw new PluginChangeError(`${dependent.name} needs this plugin; turn it off first`, 409);
	} else {
		const missing = plugin.requires?.find((required) => !isOn(required));
		if (missing) throw new PluginChangeError(`Turn on ${missing} first`, 409);
	}
	if (isOn(id) === enabled) return;
	// The disable hook runs while the plugin is still on; the enable hook once it is.
	if (!enabled) await runLifecycleHook(env, id, "plugin:disable");
	await savePluginState(env, id, { enabled });
	if (enabled) await runLifecycleHook(env, id, "plugin:enable");
	await auditPluginChange(env, actor.userId, enabled ? "enable" : "disable", { pluginId: id, surface: actor.surface });
}

// Repeating install and remove of one plugin would only churn builds.
const allowChoice = createRateLimiter();
const CHOICES_PER_MINUTE = 4;

/**
 * Records that an admin wants a plugin in or out of the build. The five-minute job commits the resulting list,
 * so several changes make one rebuild. Removing keeps the plugin's data.
 */
export async function setPluginChoice(env: CloudflareEnv, actor: { userId: string; surface: string; keyId?: string }, id: string, choice: "install" | "remove"): Promise<void> {
	const plugin = catalog.available.find((candidate) => candidate.id === id);
	if (!plugin) throw new PluginChangeError("Only plugins from the Mailflare catalog can be installed", 404);
	if (choice === "remove") {
		const usage = await detectUsage(env, catalog.available);
		const blocker = removalBlocker(id, catalog.available, usage, wantedPlugins(catalog.available, usage, await pluginChoices(env)));
		if (blocker) throw new PluginChangeError(blocker, 409);
	}
	if (!allowChoice(`${actor.keyId ?? actor.userId}:${id}`, CHOICES_PER_MINUTE)) throw new PluginChangeError("This plugin was changed too often; wait a minute", 429);
	if (choice === "remove") await runLifecycleHook(env, id, "plugin:uninstall");
	await savePluginState(env, id, { choice, choiceBy: actor.userId, choiceSurface: actor.surface, choiceAt: new Date(), ...(choice === "remove" ? { installedVersion: null } : {}) });
	await auditPluginChange(env, actor.userId, choice, { pluginId: id, surface: actor.surface, ...(actor.keyId ? { keyId: actor.keyId } : {}) });
}

export type PluginAction = "install" | "remove" | "enable" | "disable";

/** The one entry point of every surface that changes plugins. */
export async function changePlugin(env: CloudflareEnv, actor: { userId: string; surface: string; keyId?: string }, id: string, action: PluginAction): Promise<PluginOverview> {
	if (action === "enable" || action === "disable") await setPluginEnabled(env, actor, id, action === "enable");
	else await setPluginChoice(env, actor, id, action);
	return getPluginOverview(env);
}
