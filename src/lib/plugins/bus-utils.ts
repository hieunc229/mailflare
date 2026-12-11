import type { HookEvents, HookName, PluginContext, PluginDefinition } from "@mailflare/plugin-sdk";

export const DEFAULT_HOOK_TIMEOUT_MS = 2000;
export const MAX_HOOK_TIMEOUT_MS = 30_000;
const DEFAULT_PRIORITY = 100;

export type HookOutcome<K extends HookName> = { pluginId: string; result: HookEvents[K]["result"] };

export type HookRunOptions<K extends HookName> = {
	context: (plugin: PluginDefinition) => PluginContext;
	/** Builds each plugin's own event, so a plugin sees earlier changes and only its own options. */
	event: (plugin: PluginDefinition, previous: HookOutcome<K>[]) => HookEvents[K]["event"];
	onError?: (pluginId: string, hook: K, error: unknown) => void;
};

/** Plugins that implement a hook, highest priority first; ties keep registry order. */
export function pluginsForHook(plugins: PluginDefinition[], hook: HookName): PluginDefinition[] {
	return plugins
		.filter((plugin) => plugin.hooks?.[hook])
		.sort((a, b) => (b.hooks![hook]!.priority ?? DEFAULT_PRIORITY) - (a.hooks![hook]!.priority ?? DEFAULT_PRIORITY));
}

async function withTimeout<T>(work: () => T | Promise<T>, ms: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			Promise.resolve().then(work),
			new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(new Error(`Timed out after ${ms} ms`)), ms);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Runs a hook one plugin at a time. A plugin that throws or exceeds its timeout is reported and skipped:
 * nothing a plugin does here can stop mail.
 */
export async function runHook<K extends HookName>(plugins: PluginDefinition[], hook: K, options: HookRunOptions<K>): Promise<HookOutcome<K>[]> {
	const outcomes: HookOutcome<K>[] = [];
	for (const plugin of pluginsForHook(plugins, hook)) {
		const definition = plugin.hooks![hook]!;
		const timeout = Math.min(definition.timeout ?? DEFAULT_HOOK_TIMEOUT_MS, MAX_HOOK_TIMEOUT_MS);
		try {
			const event = options.event(plugin, outcomes);
			const handler = definition.handler as (event: unknown, ctx: PluginContext) => HookEvents[K]["result"];
			const result = await withTimeout(() => handler(event, options.context(plugin)), timeout);
			outcomes.push({ pluginId: plugin.id, result });
		} catch (error) {
			options.onError?.(plugin.id, hook, error);
		}
	}
	return outcomes;
}
