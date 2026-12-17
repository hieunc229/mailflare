import { dialectOf, listTableNames, quoteIdentifier } from "@/db/introspect";
import { isMissingTableError } from "@/lib/database-errors";
import catalogJson from "@/plugins/catalog.json";
import type { PluginCatalog } from "@/lib/plugins/list-types";
import { switchedOffPlugins } from "@/lib/plugins/owned-tables";
import { applyPluginMigrations } from "@/lib/plugins/migrations";
import { restoreUploadedBackup } from "./recovery";
import { BACKUP_TABLES, parseDatabaseBackup } from "./export";
import { buildRestorePreview, dropsFields, runsMigrationsAfter, skippedApps, unresolvedConflicts } from "./preview";
import type { CurrentInstallation, InstalledApp, PreviewFiles, RestoreChoices, RestorePreview } from "./preview";

const catalog = catalogJson as unknown as PluginCatalog;
/** Stored files checked per app in a preview; a backup can refer to millions. */
const FILE_CHECK_LIMIT = 200;

async function sha256(text: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

/** What this installation looks like to a restore: versions, which apps are on, which of their tables exist. */
export async function describeInstallation(db: D1Database): Promise<CurrentInstallation> {
	const dialect = dialectOf(db);
	const existing = await listTableNames(db);
	const off = await switchedOffPlugins(db, dialect);
	const newest = new Map<string, string>();
	try {
		for (const row of (await db.prepare(`SELECT plugin_id, name FROM ${quoteIdentifier(dialect, "plugin_migrations")}`).all<{ plugin_id: string; name: string }>()).results) if (row.name > (newest.get(row.plugin_id) ?? "")) newest.set(row.plugin_id, row.name);
	} catch (error) {
		if (!isMissingTableError(error)) throw error;
	}
	const apps: InstalledApp[] = catalog.available.filter((plugin) => plugin.kind === "app").map((plugin) => ({
		id: plugin.id,
		name: plugin.name,
		version: plugin.version,
		enabled: !off.has(plugin.id),
		inBuild: catalog.included.includes(plugin.id),
		tables: (plugin.tables ?? []).filter((table) => BACKUP_TABLES.includes(table)),
		present: (plugin.tables ?? []).filter((table) => existing.has(table)),
		migration: newest.get(plugin.id) ?? null,
		oldNames: plugin.oldNames ?? [],
	}));
	const plugins = catalog.available.map((plugin) => ({ id: plugin.id, version: plugin.version, enabled: !off.has(plugin.id), oldNames: plugin.oldNames ?? [] }));
	return { mailflare: catalog.coreVersion, apps, plugins, fingerprint: await sha256(JSON.stringify([catalog.coreVersion, apps.map((app) => [app.id, app.version, app.enabled, app.inBuild, app.present.length, app.migration]), plugins.map((plugin) => [plugin.id, plugin.enabled])])) };
}

/** Which of an app's stored files are missing from storage (a sample, up to FILE_CHECK_LIMIT keys). */
async function checkFiles(bucket: R2Bucket, files: Record<string, { keys: string[]; truncated: boolean; count: number }> | undefined): Promise<PreviewFiles[]> {
	const result: PreviewFiles[] = [];
	for (const [appId, entry] of Object.entries(files ?? {})) {
		const sample = entry.keys.slice(0, FILE_CHECK_LIMIT);
		const missing: string[] = [];
		for (const key of sample) if (!(await bucket.head(key).catch(() => null))) missing.push(key);
		result.push({ appId, checked: sample.length, missing, truncated: entry.truncated || entry.keys.length > sample.length });
	}
	return result;
}

/** The dry run: reads the backup and this installation, writes nothing. */
export async function previewUploadedBackup(env: CloudflareEnv, content: ArrayBuffer): Promise<RestorePreview> {
	const db = env.DB_PRIMARY ?? env.DB;
	const document = parseDatabaseBackup(content);
	const current = await describeInstallation(db);
	const counts = Object.entries(document.tables).map(([table, rows]) => [table, Array.isArray(rows) ? rows.length : 0]);
	return buildRestorePreview({ document, current, files: await checkFiles(env.BUCKET, document.files), digest: await sha256(JSON.stringify([document.createdAt, document.header ?? null, counts])) });
}

export class RestoreNeedsChoicesError extends Error {
	constructor(readonly preview: RestorePreview, readonly unresolved: RestorePreview["conflicts"], message: string) {
		super(message);
	}
}

/**
 * Restores a backup after the admin has seen the preview. Refuses, changing nothing, when a conflict has no usable
 * answer or when this installation or the backup differs from the one previewed.
 */
export async function restoreWithChoices(env: CloudflareEnv, content: ArrayBuffer, choices: RestoreChoices = {}): Promise<{ safetyBackupKey: string; migrations: string[]; missingFiles: string[] }> {
	const preview = await previewUploadedBackup(env, content);
	// A document of one app's data can only be restored as that app's section.
	if (!choices.onlyApp && preview.scopeApp) choices = { ...choices, onlyApp: preview.scopeApp };
	if (choices.token && choices.token !== preview.token) throw new RestoreNeedsChoicesError(preview, preview.conflicts, "This installation or the backup changed since the preview. Preview it again.");
	const unresolved = unresolvedConflicts(preview, choices);
	if (unresolved.length) throw new RestoreNeedsChoicesError(preview, unresolved, "Choose an option for every conflict before restoring.");
	const db = env.DB_PRIMARY ?? env.DB;
	const installed = await describeInstallation(db);
	const skipped = skippedApps(preview, choices);
	const tablesOf = (id: string) => installed.apps.find((app) => app.id === id)?.tables ?? [];
	let onlyTables: string[] | undefined;
	if (choices.onlyApp) {
		if (!installed.apps.some((app) => app.id === choices.onlyApp)) throw new Error(`Unknown app: ${choices.onlyApp}`);
		onlyTables = tablesOf(choices.onlyApp);
		if (!onlyTables.length) throw new Error("That app has no data tables to restore.");
	}
	const result = await restoreUploadedBackup(env, content, {
		skipTables: skipped.flatMap(tablesOf),
		onlyTables,
		dropUnknownColumns: dropsFields(choices),
		keepStates: { useBackup: choices.useBackupStates ?? [] },
	});
	let migrations: string[] = [];
	// A backup from an older version leaves tables without later columns; the plugin migrations bring them up to date.
	if (runsMigrationsAfter(choices) || preview.versionsUnknown) migrations = await applyPluginMigrations(db, dialectOf(db)).catch((error) => { console.error("Plugin migrations after restore failed", error); return []; });
	return { ...result, migrations, missingFiles: preview.files.flatMap((file) => file.missing) };
}

/** The bytes of a backup the installation made and kept (`backups.r2_key`). */
export async function loadStoredBackup(env: CloudflareEnv, backupId: string): Promise<ArrayBuffer | null> {
	const db = env.DB_PRIMARY ?? env.DB;
	const key = await db.prepare("SELECT r2_key FROM backups WHERE id = ? AND status = 'completed'").bind(backupId).first<string>("r2_key");
	if (!key) return null;
	return (await env.BUCKET.get(key))?.arrayBuffer() ?? null;
}

/** Same JSON for the session screen, the API and MCP: a refused restore carries the preview and what is unanswered. */
export function restoreRefusal(error: unknown): { status: number; body: Record<string, unknown> } | null {
	if (!(error instanceof RestoreNeedsChoicesError)) return null;
	return { status: 409, body: { error: error.message, preview: error.preview, unresolved: error.unresolved.map((conflict) => conflict.id) } };
}
