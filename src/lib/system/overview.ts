import { isMissingTableError } from "@/lib/database-errors";
import { buildPlugins } from "@/lib/plugins/host";
import { getPluginStates, isEnabledIn } from "@/lib/plugins/state";
import { catalog } from "@/lib/plugins/sync";
import { collectChecks, runChecks } from "./checks";
import { worstStatus } from "./checks-utils";
import type { CheckRow, SystemItem, SystemOverview } from "./types";
import { assessRelease, rollbackWarning, takenAddresses } from "@/lib/plugins/releases-utils";
import { newestAppliedMigration, readReleases, refreshReleases, releasePlugins, SDK_VERSION } from "@/lib/plugins/releases";
import { readUpstream, refreshUpstream, type UpstreamSnapshot } from "./upstream";
import { checkCompatibility, isNewer, updateStatus } from "./versions";

async function releasesOf(plugin: (typeof catalog.available)[number], snapshot: Awaited<ReturnType<typeof readReleases>>, db: D1Database): Promise<SystemItem["releases"]> {
	const saved = snapshot?.plugins[plugin.id];
	const applied = await newestAppliedMigration(db, plugin.id).catch(() => null);
	return {
		repository: plugin.repository as string,
		checkedAt: snapshot?.checkedAt ?? null,
		error: saved?.error ?? null,
		olderAvailable: saved?.fromList ?? false,
		items: (saved?.releases ?? []).map((release) => ({ ...assessRelease({ release, installed: plugin, appliedMigration: applied, all: catalog.available, coreVersion: catalog.coreVersion, sdkVersion: SDK_VERSION, taken: takenAddresses(catalog) }), publishedAt: release.publishedAt })),
	};
}

const toItem = (checks: CheckRow[]): SystemItem["checks"] =>
	checks.map((check) => ({ id: check.id, title: check.title, status: check.result?.status ?? "warning", message: check.result?.message ?? "", fix: check.result?.fix ?? null }));

/**
 * Every app and plugin in this installation with its status, what is missing, its version, whether a newer
 * version exists and whether the installed versions work together. Checks run now; upstream versions come from
 * the last time an admin asked (`refresh`).
 */
export async function getSystemOverview(env: CloudflareEnv, options: { refresh?: boolean } = {}): Promise<SystemOverview> {
	const built = new Set(buildPlugins().map((plugin) => plugin.id));
	const states = await getPluginStates(env);
	const rows = await runChecks(await collectChecks(env));
	let upstream: UpstreamSnapshot | null = null;
	try {
		upstream = options.refresh ? await refreshUpstream(env, catalog.available) : await readUpstream(env);
	} catch (error) {
		if (!isMissingTableError(error)) console.error("Reading upstream versions failed", error);
	}

	const releaseSnapshot = options.refresh && releasePlugins().length ? await refreshReleases(env).catch(() => null) : await readReleases(env).catch(() => null);
	const db = env.DB_PRIMARY ?? env.DB;
	const items: SystemItem[] = await Promise.all(catalog.available.map(async (plugin) => {
		const checks = rows.filter((row) => row.owner === plugin.id);
		const inBuild = built.has(plugin.id);
		return {
			id: plugin.id,
			name: plugin.name,
			kind: plugin.kind,
			version: plugin.version,
			inBuild,
			enabled: inBuild && isEnabledIn(states, plugin.id),
			status: inBuild ? worstStatus(checks.flatMap((check) => (check.result ? [check.result] : []))) : "ok",
			checks: toItem(checks),
			compatibility: checkCompatibility(plugin, catalog.available, catalog.coreVersion, (id) => built.has(id)),
			update: upstream ? updateStatus(plugin, upstream.items.find((item) => item.id === plugin.id), catalog.available, catalog.coreVersion, upstream.systemVersion) : null,
			releases: plugin.repository ? await releasesOf(plugin, releaseSnapshot, db) : null,
			rollbackWarning: inBuild ? rollbackWarning(plugin, states.get(plugin.id)?.installedVersion) : null,
		};
	}));
	const systemChecks = rows.filter((row) => row.owner === "system");
	const system: SystemItem = {
		id: "system",
		name: "Mailflare",
		kind: "feature",
		version: catalog.coreVersion,
		inBuild: true,
		enabled: true,
		status: worstStatus(systemChecks.flatMap((check) => (check.result ? [check.result] : []))),
		checks: toItem(systemChecks),
		compatibility: { ok: true, problems: [] },
		releases: null,
		rollbackWarning: null,
		update: upstream?.systemVersion && isNewer(upstream.systemVersion, catalog.coreVersion) ? { available: upstream.systemVersion, after: [] } : upstream ? { available: null, after: [] } : null,
	};
	return { systemVersion: catalog.coreVersion, system, items, updatesCheckedAt: upstream?.checkedAt ?? null };
}
