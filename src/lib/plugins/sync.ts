import { isMissingTableError } from "@/lib/database-errors";
import { isOffWorkers, isVercelRuntime } from "@/lib/runtime";
import catalogJson from "@/plugins/catalog.json";
import { readListFile, repositoryTarget, writeListFile } from "./github-list";
import type { PluginCatalog, PluginListFile, PluginSyncStatus } from "./list-types";
import { nextListFile, serializeListFile, wantedPlugins } from "./list-utils";
import { getPluginStates } from "./state";
import { createPluginStorage } from "./storage";
import { detectUsage } from "./usage";

export const catalog = catalogJson as unknown as PluginCatalog;

/** How often an unchanged list is compared with the repository again (a self-update may have removed it). */
const RECHECK_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000;

type SyncRecord = PluginSyncStatus & { signature: string };

// `$core` cannot be a plugin id, so no plugin can read or forge this record.
const store = (env: CloudflareEnv) => createPluginStorage(env, "$core");

export async function pluginChoices(env: CloudflareEnv): Promise<Map<string, "install" | "remove">> {
	return new Map([...(await getPluginStates(env))].flatMap(([id, state]) => (state.choice ? [[id, state.choice] as const] : [])));
}

/** Only Git-built deployments read a committed list; the self-hosted server does not. */
function listTarget(env: CloudflareEnv) {
	if (isOffWorkers(env) && !isVercelRuntime(env)) return { reason: "Self-hosted installs choose plugins when the image is built" };
	return repositoryTarget(env);
}

export async function getSyncStatus(env: CloudflareEnv): Promise<PluginSyncStatus> {
	const target = listTarget(env);
	if ("reason" in target) return { state: "manual", detail: target.reason, checkedAt: null };
	const record = (await store(env).get<SyncRecord>("sync", "list").catch(() => null))?.data;
	return record ? { state: record.state, detail: record.detail, checkedAt: record.checkedAt } : { state: "pending", detail: null, checkedAt: null };
}

/**
 * Commits the plugin list when what the installation needs differs from the file in its repository. The commit
 * is what rebuilds the app, so nothing else is triggered. Runs from the five-minute cron.
 */
export async function syncPluginList(env: CloudflareEnv, now: Date = new Date(), fetcher: typeof fetch = fetch): Promise<void> {
	if (!catalog.available.length) return;
	const target = listTarget(env);
	if ("reason" in target) return;
	let previous: SyncRecord | undefined;
	try {
		previous = (await store(env).get<SyncRecord>("sync", "list"))?.data;
	} catch (error) {
		// Without the plugin tables there are no saved choices to honour yet.
		if (isMissingTableError(error)) return;
		throw error;
	}
	const usage = await detectUsage(env, catalog.available);
	const wanted = wantedPlugins(catalog.available, usage, await pluginChoices(env));
	const signature = JSON.stringify([catalog.buildId, target.repository, target.ref, wanted]);
	if (previous?.signature === signature) {
		const age = now.getTime() - Date.parse(previous.checkedAt ?? "");
		if (age < (previous.state === "failed" ? RETRY_MS : RECHECK_MS)) return;
	}
	const save = (state: PluginSyncStatus["state"], detail: string | null) =>
		store(env).put("sync", "list", { signature, state, detail, checkedAt: now.toISOString() } satisfies SyncRecord);
	try {
		const existing = await readListFile(target, fetcher);
		let current: PluginListFile | null = null;
		if (existing) {
			try {
				current = JSON.parse(existing.text) as PluginListFile;
				if (current.include !== undefined && !Array.isArray(current.include)) throw new Error("include");
			} catch {
				// Overwriting would lose the admin's own list.
				throw new Error("mailflare.plugins.json in the repository is not valid; fix or delete it");
			}
		}
		const next = serializeListFile(nextListFile(current, catalog.available, wanted));
		if (existing?.text !== next) await writeListFile(target, next, existing?.sha ?? null, fetcher);
		await save("synced", null);
	} catch (error) {
		await save("failed", error instanceof Error ? error.message : "The plugin list could not be updated");
		throw error;
	}
}
