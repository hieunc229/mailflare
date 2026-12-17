import { isMissingTableError } from "@/lib/database-errors";
import { isOffWorkers, isVercelRuntime } from "@/lib/runtime";
import { catalog } from "./catalog";
import { readListFile, repositoryTarget, writeListFile } from "./github-list";
import type { PluginSyncStatus } from "./list-types";
import { addMissingPlugins, listKeyId, parseListText, PLUGIN_ORGANIZATION, serializeListFile, usedConnectors } from "./list-utils";
import { getPluginStates } from "./state";
import { createPluginStorage } from "./storage";
import { detectUsage } from "./usage";

export { catalog };

/** How often an unchanged list is compared with the repository again (a self-update may have removed it). */
const RECHECK_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000;

type SyncRecord = PluginSyncStatus & { signature: string };

// `$core` cannot be a plugin id, so no plugin can read or forge this record.
const store = (env: CloudflareEnv) => createPluginStorage(env, "$core");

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
 * Adds to the plugin list what this installation uses and the list lacks. The admin's saved list is final: this never
 * removes or changes an entry, and does nothing while a save is still being deployed (the running build is older than
 * the file, so it would undo it). The commit is what rebuilds the app. Runs from the five-minute cron.
 */
export async function syncPluginList(env: CloudflareEnv, now: Date = new Date(), fetcher: typeof fetch = fetch): Promise<void> {
	if (!catalog.available.length) return;
	const target = listTarget(env);
	if ("reason" in target) return;
	// Imported here: changes.ts needs the admin module, which needs this one.
	const { isSaveOpen, refreshSave } = await import("./changes");
	// Follows the last save too, so the clean-up after it happens even when nobody has the screen open.
	if (isSaveOpen(await refreshSave(env, fetcher).catch(() => null), now)) return;
	let previous: SyncRecord | undefined;
	try {
		previous = (await store(env).get<SyncRecord>("sync", "list"))?.data;
	} catch (error) {
		// Without the plugin tables there are no saved states to honour yet.
		if (isMissingTableError(error)) return;
		throw error;
	}
	const usage = await detectUsage(env, catalog.available);
	const wanted = usedConnectors(catalog.available, usage).filter((id) => catalog.included.includes(id));
	const signature = JSON.stringify([catalog.buildId, target.repository, target.ref, wanted]);
	if (previous?.signature === signature) {
		const age = now.getTime() - Date.parse(previous.checkedAt ?? "");
		if (age < (previous.state === "failed" ? RETRY_MS : RECHECK_MS)) return;
	}
	const save = (state: PluginSyncStatus["state"], detail: string | null) =>
		store(env).put("sync", "list", { signature, state, detail, checkedAt: now.toISOString() } satisfies SyncRecord);
	try {
		const existing = await readListFile(target, fetcher);
		let current: Record<string, string | null> | null = null;
		if (existing) {
			try {
				current = parseListText(existing.text);
			} catch {
				// Overwriting would lose the admin's own list.
				throw new Error("mailflare.config.json in the repository is not valid; fix or delete it");
			}
		}
		// A file that names plugins this build does not have is a change waiting for its build: leave it alone.
		const ahead = Object.keys(current ?? {}).some((key) => !catalog.included.includes(listKeyId(key)));
		const next = ahead ? null : addMissingPlugins(current, wanted, catalog.available, catalog.organization ?? PLUGIN_ORGANIZATION, catalog.included);
		if (next) await writeListFile(target, serializeListFile(next, existing?.text), existing?.sha ?? null, fetcher);
		await save("synced", null);
	} catch (error) {
		await save("failed", error instanceof Error ? error.message : "The plugin list could not be updated");
		throw error;
	}
}
