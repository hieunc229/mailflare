import { isNewerVersion } from "./releases-utils";
import { getDb } from "@/db";
import { listAccessibleMailboxes } from "@/lib/mailboxes/access";
import type { DecorateListEvent, HookName, PluginDefinition } from "@mailflare/plugin-sdk";
import { plugins } from "@/plugins/generated";
import { idsOf, resolveAlias } from "./alias";
import { pluginsForHook, runHook, type HookRunOptions } from "./bus-utils";
import { pluginContext } from "./context";
import { getPluginStates, isEnabledIn, savePluginState } from "./state";
import type { PluginJobMessage } from "./jobs-types";

/** The plugins in this build. */
export function buildPlugins(): PluginDefinition[] {
	return plugins;
}

export function findPlugin(id: string): PluginDefinition | undefined {
	return plugins.find((plugin) => plugin.id === resolveAlias(id));
}

export async function isPluginEnabled(env: CloudflareEnv, id: string): Promise<boolean> {
	return !!findPlugin(id) && isEnabledIn(await getPluginStates(env), resolveAlias(id));
}

/** Enabled plugins that implement the hook. Reads nothing when none does, so hot paths cost nothing. */
async function listeners(env: CloudflareEnv, hook: HookName): Promise<PluginDefinition[]> {
	const found = pluginsForHook(plugins, hook);
	if (!found.length) return found;
	const states = await getPluginStates(env);
	return found.filter((plugin) => isEnabledIn(states, plugin.id));
}

async function run<K extends HookName>(env: CloudflareEnv, hook: K, event: HookRunOptions<K>["event"]) {
	return runHook(await listeners(env, hook), hook, {
		context: (plugin) => pluginContext(env, plugin),
		event,
		onError: (pluginId, name, error) => console.error(`Plugin ${pluginId} failed in ${name}`, error),
	});
}

/**
 * The HTML to hand to the provider. Plugins change only this string; a failing plugin leaves it as it was.
 */
export async function transformOutgoingHtml(
	env: CloudflareEnv,
	message: { messageId: string; from: string; to: string; subject: string; html: string | undefined; publicOrigin: string | undefined; options: Record<string, Record<string, unknown>> | undefined },
): Promise<string | undefined> {
	const { options, ...event } = message;
	const latest = (outcomes: { result: { html?: string } | void }[]) => outcomes.reduce((html, { result }) => (typeof result?.html === "string" ? result.html : html), event.html);
	try {
		const outcomes = await run(env, "email:beforeDeliver", (plugin, previous) => ({ ...event, html: latest(previous), options: Object.assign({}, ...idsOf(plugin.id).map((id) => options?.[id])) }));
		return latest(outcomes);
	} catch (error) {
		console.error("Plugin hooks failed before delivery", error);
		return event.html;
	}
}

export async function emitAfterDeliver(env: CloudflareEnv, event: { messageId: string; from: string; to: string }): Promise<void> {
	await run(env, "email:afterDeliver", () => ({ ...event })).catch((error) => console.error("Plugin hooks failed after delivery", error));
}

export async function emitAfterReceive(env: CloudflareEnv, event: { messageId: string; mailboxId: string }): Promise<void> {
	await run(env, "message:afterReceive", () => ({ ...event })).catch((error) => console.error("Plugin hooks failed after receiving", error));
}

/** Per message id, each plugin's extra fields under its own id. Core fields cannot be touched. */
export async function decorateMessageList(env: CloudflareEnv, event: DecorateListEvent): Promise<Map<string, Record<string, Record<string, unknown>>>> {
	const decorated = new Map<string, Record<string, Record<string, unknown>>>();
	if (!event.messages.length) return decorated;
	try {
		const outcomes = await run(env, "messages:decorateList", () => ({ userId: event.userId, messages: event.messages.map((message) => ({ ...message })) }));
		const listed = new Set(event.messages.map((message) => message.id));
		for (const { pluginId, result } of outcomes) {
			for (const [messageId, fields] of Object.entries(result ?? {})) {
				if (listed.has(messageId)) decorated.set(messageId, { ...decorated.get(messageId), [pluginId]: fields });
			}
		}
	} catch (error) {
		console.error("Plugin hooks failed on the message list", error);
	}
	return decorated;
}

/**
 * The mailboxes a view over all inboxes loads. Plugins only narrow the list; an empty or failed answer keeps it,
 * so a list never falls back to a wider query.
 */
export async function scopeUnifiedMailboxes(env: CloudflareEnv, user: Parameters<typeof listAccessibleMailboxes>[1], mailboxIds: string[]): Promise<string[]> {
	try {
		if (mailboxIds.length < 2 || !(await listeners(env, "mail:unifiedScope")).length) return mailboxIds;
		const accessible = await listAccessibleMailboxes(getDb(env), user);
		const primaryMailboxId = accessible.find((mailbox) => mailbox.isPrimary)?.id ?? accessible[0]?.id ?? mailboxIds[0];
		let scope = mailboxIds;
		const outcomes = await run(env, "mail:unifiedScope", () => ({ userId: user.id, mailboxIds: [...mailboxIds], primaryMailboxId }));
		for (const { result } of outcomes) {
			if (!result) continue;
			const narrowed = scope.filter((id) => result.mailboxIds.includes(id));
			if (narrowed.length) scope = narrowed;
		}
		return scope;
	} catch (error) {
		console.error("Plugin hooks failed on the mailbox scope", error);
		return mailboxIds;
	}
}

export async function runPluginCron(env: CloudflareEnv, now: Date, schedule: "frequent" | "daily"): Promise<void> {
	await run(env, "cron", () => ({ now, schedule }));
}

export async function processPluginJob(env: CloudflareEnv, message: PluginJobMessage): Promise<void> {
	const plugin = findPlugin(message.pluginId);
	// A job for a plugin that left the build or is switched off is dropped, not retried forever.
	if (!plugin?.hooks?.["queue:job"] || !(await isPluginEnabled(env, plugin.id))) return;
	await plugin.hooks["queue:job"].handler({ job: message.job, payload: message.payload }, pluginContext(env, plugin));
}

export async function runLifecycleHook(env: CloudflareEnv, pluginId: string, hook: "plugin:install" | "plugin:uninstall" | "plugin:enable" | "plugin:disable"): Promise<void> {
	const plugin = findPlugin(pluginId);
	if (!plugin) return;
	await runHook([plugin], hook, {
		context: () => pluginContext(env, plugin),
		event: () => ({}),
		onError: (id, name, error) => console.error(`Plugin ${id} failed in ${name}`, error),
	});
}

/** Runs the install hook once per version, from the daily job. A plugin that is built but off installs nothing. */
export async function installNewPlugins(env: CloudflareEnv): Promise<void> {
	const states = await getPluginStates(env);
	for (const plugin of plugins) {
		if (!isEnabledIn(states, plugin.id)) continue;
		const installed = states.get(plugin.id)?.installedVersion;
		if (installed === plugin.version) continue;
		// A build older than the version that last ran the install step (a rollback): never run it again, Admin → System shows the warning.
		if (installed && isNewerVersion(installed, plugin.version)) continue;
		await runLifecycleHook(env, plugin.id, "plugin:install");
		await savePluginState(env, plugin.id, { installedVersion: plugin.version });
	}
}
