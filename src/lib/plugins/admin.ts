import { newId } from "@/lib/ids";
import { getDb } from "@/db";
import { auditLogs } from "@/db/schema";
import { buildPlugins, runLifecycleHook } from "./host";
import { getPluginStates, savePluginState } from "./state";
import type { PluginSummary } from "./types";

/** The plugins in this build with their runtime state. */
export async function listBuildPlugins(env: CloudflareEnv): Promise<PluginSummary[]> {
	const states = await getPluginStates(env);
	return buildPlugins().map((plugin) => ({
		id: plugin.id,
		name: plugin.name,
		description: plugin.description ?? null,
		version: plugin.version,
		capabilities: plugin.capabilities,
		requires: plugin.requires ?? [],
		enabled: states.get(plugin.id)?.enabled ?? true,
		settingsSchema: Object.fromEntries(Object.entries(plugin.settingsSchema ?? {}).map(([name, field]) => [name, { type: field.type, label: field.label }])),
	}));
}

export async function auditPluginChange(env: CloudflareEnv, userId: string, action: string, metadata: Record<string, unknown>): Promise<void> {
	await getDb(env).insert(auditLogs).values({ id: newId("audit"), actorUserId: userId, action: `plugin.${action}`, metadata: JSON.stringify(metadata) });
}

export class PluginChangeError extends Error {
	constructor(message: string, readonly status: 400 | 404 | 409) {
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
