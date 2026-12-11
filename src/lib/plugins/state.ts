import { getDb } from "@/db";
import { pluginStates } from "@/db/schema";
import { isMissingTableError } from "@/lib/database-errors";
import catalogJson from "@/plugins/catalog.json";
import type { PluginCatalog } from "./list-types";
import { enabledByDefault } from "./list-utils";
import type { PluginState } from "./types";

const CACHE_MS = 15_000;
const defaults = new Map((catalogJson as unknown as PluginCatalog).available.map((plugin) => [plugin.id, enabledByDefault(plugin)]));

/**
 * Whether a plugin is on: the admin's saved choice, else its default. A plugin that is in a build but was never
 * switched on stays off, so new apps arrive off even in a `full` build.
 */
export function isEnabledIn(states: Map<string, PluginState>, id: string): boolean {
	return states.get(id)?.enabled ?? defaults.get(id) ?? true;
}
// Per process or isolate, keyed by binding so tests and multiple databases never share answers.
const cache = new WeakMap<object, { at: number; states: Map<string, PluginState> }>();

/** Saved plugin states. A database without the table means every plugin has its default. */
export async function getPluginStates(env: CloudflareEnv): Promise<Map<string, PluginState>> {
	const cached = cache.get(env.DB);
	if (cached && Date.now() - cached.at < CACHE_MS) return cached.states;
	let states = new Map<string, PluginState>();
	try {
		const rows = await getDb(env).select().from(pluginStates);
		states = new Map(rows.map((row) => [row.pluginId, { enabled: row.enabled, installedVersion: row.installedVersion, choice: row.choice }]));
	} catch (error) {
		if (!isMissingTableError(error)) console.error("Reading plugin states failed", error);
	}
	cache.set(env.DB, { at: Date.now(), states });
	return states;
}

export async function savePluginState(env: CloudflareEnv, pluginId: string, patch: Partial<typeof pluginStates.$inferInsert>): Promise<void> {
	// A first row must not switch on something that is off by default (the column default is on).
	const values = { enabled: defaults.get(pluginId) ?? true, ...patch, pluginId, updatedAt: new Date() };
	await getDb(env).insert(pluginStates).values(values).onConflictDoUpdate({ target: pluginStates.pluginId, set: { ...patch, updatedAt: values.updatedAt } });
	cache.delete(env.DB);
}
