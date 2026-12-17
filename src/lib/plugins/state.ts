import { getDb } from "@/db";
import { pluginStates } from "@/db/schema";
import { isMissingTableError } from "@/lib/database-errors";
import { plugins } from "@/plugins/generated";
import { catalog } from "./catalog";
import { resolveAlias } from "./alias";
import { renameMap } from "./list-utils";
import type { PluginState } from "./types";

const CACHE_MS = 15_000;

/** Whether a plugin is on: the admin's saved choice, else on. Everything in a build starts on. */
export function isEnabledIn(states: Map<string, PluginState>, id: string): boolean {
	return states.get(resolveAlias(id))?.enabled ?? true;
}
// Per process or isolate, keyed by binding so tests and multiple databases never share answers.
const cache = new WeakMap<object, { at: number; states: Map<string, PluginState> }>();

/** Why this plugin cannot run with the settings at hand; null when it can, or when it does not say. */
export function configErrorOf(env: CloudflareEnv, id: string): string | null {
	const plugin = plugins.find((candidate) => candidate.id === resolveAlias(id));
	if (!plugin?.configError) return null;
	const values = env as unknown as Record<string, unknown>;
	return plugin.configError(Object.fromEntries((plugin.env ?? []).map((name) => [name, typeof values[name] === "string" ? (values[name] as string) : undefined])));
}

/** A plugin with incomplete settings counts as off, whatever is saved. */
function blockIncomplete(env: CloudflareEnv, states: Map<string, PluginState>): Map<string, PluginState> {
	for (const plugin of plugins) {
		const reason = isEnabledIn(states, plugin.id) ? configErrorOf(env, plugin.id) : null;
		if (!reason) continue;
		const saved = states.get(plugin.id) ?? { installedVersion: null, choice: null };
		states.set(plugin.id, { ...saved, enabled: false, blocked: reason });
	}
	return states;
}

/** Saved plugin states, with incomplete plugins off. A database without the table means every other plugin is on. */
export async function getPluginStates(env: CloudflareEnv): Promise<Map<string, PluginState>> {
	const cached = cache.get(env.DB);
	if (cached && Date.now() - cached.at < CACHE_MS) return cached.states;
	let states = new Map<string, PluginState>();
	try {
		const rows = await getDb(env).select().from(pluginStates);
		states = new Map(rows.map((row) => [row.pluginId, { enabled: row.enabled, installedVersion: row.installedVersion, choice: row.choice }]));
		// A state saved under a plugin's old id still counts until the move to the new id has happened (see rename.ts).
		for (const [old, id] of Object.entries(renameMap(catalog.available))) {
			const saved = states.get(old);
			if (saved && !states.has(id)) states.set(id, saved);
		}
	} catch (error) {
		if (!isMissingTableError(error)) console.error("Reading plugin states failed", error);
	}
	blockIncomplete(env, states);
	cache.set(env.DB, { at: Date.now(), states });
	return states;
}

export async function savePluginState(env: CloudflareEnv, pluginId: string, patch: Partial<typeof pluginStates.$inferInsert>): Promise<void> {
	const values = { enabled: true, ...patch, pluginId, updatedAt: new Date() };
	await getDb(env).insert(pluginStates).values(values).onConflictDoUpdate({ target: pluginStates.pluginId, set: { ...patch, updatedAt: values.updatedAt } });
	cache.delete(env.DB);
}
