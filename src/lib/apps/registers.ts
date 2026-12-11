import type { AccountEvent, AccountEventInput, AppJobEntry, PluginDefinition } from "@mailflare/plugin-sdk";
import { buildPlugins } from "@/lib/plugins/host";
import { getPluginStates, isEnabledIn } from "@/lib/plugins/state";
import { createPluginStorage } from "@/lib/plugins/storage";
import { catalog } from "@/lib/plugins/sync";
import { isAppOn } from "./availability-utils";

/*
 * System side of the registers an app can add to (packages/plugin-sdk "PluginRegisters"). The system decides when
 * something happens (a user is deleted, a timer fires); the apps built in say what they do about it. Nothing here is
 * called for an app that is off, so a switched-off Calendar sends no reminders and keeps no phone sync.
 */

/** Whether this build item may act now: an app must be on and have what it requires, anything else just be enabled. */
async function isActive(env: CloudflareEnv, plugin: PluginDefinition): Promise<boolean> {
	const states = await getPluginStates(env);
	const entry = catalog.available.find((item) => item.id === plugin.id);
	if (entry?.kind === "app") return isAppOn(catalog.available, new Set(buildPlugins().map((item) => item.id)), states, plugin.id);
	return isEnabledIn(states, plugin.id);
}

export async function activePlugins(env: CloudflareEnv, uses: (plugin: PluginDefinition) => boolean): Promise<PluginDefinition[]> {
	const found = buildPlugins().filter(uses);
	const active: PluginDefinition[] = [];
	for (const plugin of found) if (await isActive(env, plugin)) active.push(plugin);
	return active;
}

/** Runs the recurring tasks of every active app for one cadence. One failing task is logged and never stops the others. */
export async function runAppJobs(env: CloudflareEnv, now: Date, schedule: AppJobEntry["schedule"]): Promise<void> {
	for (const plugin of await activePlugins(env, (item) => !!item.registers?.["app.jobs"]?.some((job) => job.schedule === schedule))) {
		for (const job of plugin.registers?.["app.jobs"] ?? []) {
			if (job.schedule !== schedule) continue;
			try {
				await job.run({ env, now });
			} catch (error) {
				console.error(`${job.name} (${plugin.id}) failed`, error);
			}
		}
	}
}

export type CleanupFailure = { owner: string; entry: string; event: AccountEvent; userId: string; message: string; at: string };

const FAILURES = "cleanup-failures";
const MAX_FAILURES = 50;

const failureStore = (env: CloudflareEnv) => createPluginStorage(env, "$core");

/** What the apps could not clean up after account events, newest first, for the System page. */
export async function listCleanupFailures(env: CloudflareEnv): Promise<CleanupFailure[]> {
	try {
		const record = await failureStore(env).get<CleanupFailure[]>(FAILURES, "list");
		// A failure stays listed for 30 days, long enough for an administrator to look at it.
		const cutoff = Date.now() - 30 * 86_400_000;
		return (record?.data ?? []).filter((failure) => Date.parse(failure.at) >= cutoff);
	} catch {
		return [];
	}
}

export async function clearCleanupFailures(env: CloudflareEnv): Promise<void> {
	await failureStore(env).delete(FAILURES, "list").catch(() => undefined);
}

async function recordFailure(env: CloudflareEnv, failure: CleanupFailure): Promise<void> {
	try {
		const list = [failure, ...(await listCleanupFailures(env))].slice(0, MAX_FAILURES);
		await failureStore(env).put(FAILURES, "list", list);
	} catch (error) {
		console.error("Could not record an account cleanup failure", error);
	}
}

/**
 * Tells every active app that something happened to an account. Each entry runs on its own: a failure is logged and
 * listed on Admin -> System, never thrown, so one broken app cannot stop the deletion or the other apps.
 * Returns how many entries failed.
 */
export async function emitAccountEvent(env: CloudflareEnv, event: AccountEvent, input: Omit<AccountEventInput, "env">): Promise<number> {
	let failed = 0;
	for (const plugin of await activePlugins(env, (item) => !!item.registers?.["account.events"]?.some((entry) => entry.event === event))) {
		for (const entry of plugin.registers?.["account.events"] ?? []) {
			if (entry.event !== event) continue;
			try {
				await entry.handler({ ...input, env });
			} catch (error) {
				failed += 1;
				console.error(`${plugin.id} could not handle ${event}`, { entry: entry.id, userId: input.userId, error });
				await recordFailure(env, { owner: plugin.id, entry: entry.id, event, userId: input.userId, message: error instanceof Error ? error.message : String(error), at: new Date().toISOString() });
			}
		}
	}
	return failed;
}

/**
 * A service another app offers (`calendar.v1`), or null when nothing active offers it. The caller skips its own
 * feature on null; it never needs to know which package answered.
 */
export async function getService<T>(env: CloudflareEnv, name: string): Promise<T | null> {
	for (const plugin of await activePlugins(env, (item) => !!item.registers?.services?.[name])) return plugin.registers!.services![name] as T;
	return null;
}
