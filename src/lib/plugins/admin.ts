import { newId } from "@/lib/ids";
import { getDb } from "@/db";
import { auditLogs } from "@/db/schema";
import { migrationDialect } from "./dialect";
import { buildPlugins, runLifecycleHook } from "./host";
import { dataCleanupBlocker } from "./data";
import { applyPluginMigrations } from "./migrations";
import { getMissingSettings } from "./missing";
import { configErrorOf, getPluginStates, isEnabledIn, savePluginState } from "./state";
import type { PluginOverview, PluginUsage } from "./list-types";
import { removalBlocker } from "./list-utils";
import { catalog } from "./catalog";
import { getSyncStatus } from "./sync";
import { detectUsage } from "./usage";

/** Every plugin this release knows, with what this build, the installation and the admin say about it. */
export async function getPluginOverview(env: CloudflareEnv): Promise<PluginOverview> {
	const states = await getPluginStates(env);
	const usage = await detectUsage(env, catalog.available);
	// The save in flight (or failed): the live build does not have it yet.
	const { readSaveRecord, saveStatus } = await import("./changes");
	const save = saveStatus(await readSaveRecord(env));
	const wanted = catalog.included;
	const built = new Map(buildPlugins().map((plugin) => [plugin.id, plugin]));
	const cleanup = new Map(await Promise.all(catalog.available.filter((plugin) => plugin.tables?.length).map(async (plugin): Promise<[string, string | null]> => [plugin.id, await dataCleanupBlocker(env, plugin)])));
	const missing = await getMissingSettings(env);
	return {
		buildId: catalog.buildId,
		sync: await getSyncStatus(env),
		save,
		plugins: catalog.available.map((plugin) => {
			const choice: "install" | "remove" | null = save && save.state !== "failed" ? (save.setIds.includes(plugin.id) ? "install" : save.removeIds.includes(plugin.id) ? "remove" : null) : null;
			const inBuild = built.has(plugin.id);
			return {
				...plugin,
				inBuild,
				missing: missing.get(plugin.id) ?? [],
				enabled: inBuild && isEnabledIn(states, plugin.id),
				used: usage.get(plugin.id)?.used ?? false,
				usedBecause: usage.get(plugin.id)?.reason ?? null,
				choice,
				needsRedeploy: choice !== null,
				removalBlockedBy: removalBlocker(plugin.id, catalog.available, usage, wanted),
				// An app that owns tables can drop them ("Remove data") or leave them when it is removed.
				ownsData: !!plugin.tables?.length,
				dataCleanupBlockedBy: cleanup.get(plugin.id) ?? null,
				// Removal is blocked only by the app's data: it can go with "Keep data".
				removalBlockedUnlessDataKept: plugin.kind === "app" && !!plugin.tables?.length && removalBlocker(plugin.id, catalog.available, usage, wanted) !== null && removalBlocker(plugin.id, catalog.available, withoutUsage(usage, plugin.id), wanted) === null,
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

/**
 * Switches an app or feature on or off without rebuilding. Providers and database connectors have no switch (they
 * work by being selected). Something others need, the last app, and a required app stay on.
 */
export async function setPluginEnabled(env: CloudflareEnv, actor: { userId: string; surface: string }, id: string, enabled: boolean): Promise<void> {
	const plugin = buildPlugins().find((candidate) => candidate.id === id);
	const entry = catalog.available.find((candidate) => candidate.id === id);
	if (!plugin || !entry) throw new PluginChangeError("This plugin is not in the current build", 404);
	const states = await getPluginStates(env);
	const isOn = (pluginId: string) => isEnabledIn(states, pluginId);
	const built = buildPlugins().map((candidate) => catalog.available.find((other) => other.id === candidate.id)).filter((other): other is NonNullable<typeof other> => !!other);
	if (entry.kind !== "app" && entry.kind !== "feature") throw new PluginChangeError("Connectors cannot be turned off; they work once selected, and one that is not in use can be removed", 409);
	if (!enabled) {
		if (entry.required) throw new PluginChangeError(`${entry.name} is required by Mailflare`, 409);
		// Providers and drivers have no switch: they just go unused while what they serve is off.
		const dependent = built.find((other) => (other.kind === "app" || other.kind === "feature") && other.requires.includes(id) && isOn(other.id));
		if (dependent) throw new PluginChangeError(`${dependent.name} needs this plugin; turn it off first`, 409);
		// The Launcher only lists other apps (no `menu`), so it does not count as the one that stays.
		if (entry.app?.menu && isOn(id) && !built.some((other) => other.app?.menu && other.id !== id && isOn(other.id))) throw new PluginChangeError("At least one app must stay on", 409);
	} else {
		const missing = entry.requires.find((required) => !isOn(required));
		if (missing) throw new PluginChangeError(`Turn on ${catalog.available.find((other) => other.id === missing)?.name ?? missing} first`, 409);
		const incomplete = configErrorOf(env, id);
		if (incomplete) throw new PluginChangeError(incomplete, 409);
	}
	if (isOn(id) === enabled) return;
	// The disable hook runs while the plugin is still on; the enable hook once it is.
	if (!enabled) await runLifecycleHook(env, id, "plugin:disable");
	await savePluginState(env, id, { enabled });
	if (enabled) {
		// An app's tables may be gone ("Remove data"); its migrations bring them back before it is used.
		try {
			await applyPluginMigrations(env.DB, migrationDialect(env.DB), { only: id });
		} catch (error) {
			await savePluginState(env, id, { enabled: false });
			throw new PluginChangeError(error instanceof Error ? error.message : "The database update for this plugin failed", 409);
		}
		await runLifecycleHook(env, id, "plugin:enable");
	}
	await auditPluginChange(env, actor.userId, enabled ? "enable" : "disable", { pluginId: id, surface: actor.surface });
}

/** The usage map with one plugin counted as unused (its data is being kept on purpose). */
function withoutUsage(usage: Map<string, PluginUsage>, id: string): Map<string, PluginUsage> {
	return new Map(usage).set(id, { used: false, reason: null });
}

export type PluginAction = "install" | "remove" | "enable" | "disable";

/**
 * The one entry point of every surface that changes plugins. On and off apply at once. Install and remove are one
 * save through the plugin update workflow (`savePluginChanges`), the same path the System screen takes.
 */
export async function changePlugin(env: CloudflareEnv, actor: { userId: string; surface: string; keyId?: string }, id: string, action: PluginAction, options: { keepData?: boolean } = {}): Promise<PluginOverview> {
	if (action === "enable" || action === "disable") await setPluginEnabled(env, actor, id, action === "enable");
	else {
		const { savePluginChanges } = await import("./changes");
		await savePluginChanges(env, actor, { action, ids: [id], keepData: { [id]: options.keepData !== false } });
	}
	return getPluginOverview(env);
}
