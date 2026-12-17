import type { BackupHeader, DatabaseBackupDocument } from "./types";

/**
 * The restore preview: what a restore would do to each app and every conflict, with the options for each. It is a pure
 * function of the backup and a description of this installation, so it can be tested alone; `service-preview.ts` gathers
 * the description from the database. Nothing here writes anything.
 */

export type PreviewOptionId = "fix-first" | "skip-app" | "restore-anyway" | "drop-fields" | "migrate-after" | "restore-list-missing" | "cancel";
export type PreviewOption = { id: PreviewOptionId; label: string; recommended?: boolean };
export type PreviewConflict = { id: string; appId: string | null; kind: "app-unavailable" | "newer" | "older" | "files-missing"; message: string; options: PreviewOption[] };
export type PreviewApp = { id: string; name: string; action: "restore" | "skip"; reason: string | null; rows: number };
export type PreviewStateChange = { id: string; backup: boolean; current: boolean };
export type PreviewFiles = { appId: string; checked: number; missing: string[]; truncated: boolean };

export type RestorePreview = {
	/** Changes when this installation or the backup differs from the one previewed; a restore must send it back. */
	token: string;
	createdAt: string;
	/** Versions the backup was made on; null for a backup from before they were written. */
	header: BackupHeader | null;
	versionsUnknown: boolean;
	/** Set when the file holds one app's data only; it can only be restored as that app's section. */
	scopeApp: string | null;
	apps: PreviewApp[];
	conflicts: PreviewConflict[];
	stateChanges: PreviewStateChange[];
	files: PreviewFiles[];
};

export type RestoreChoices = {
	token?: string;
	/** Conflict id to the id of the option picked. */
	decisions?: Record<string, PreviewOptionId>;
	/** Plugin ids whose on/off state is taken from the backup (every other keeps this installation's). */
	useBackupStates?: string[];
	/** Restore only this app's section. */
	onlyApp?: string | null;
};

export type InstalledApp = { id: string; name: string; version: string; enabled: boolean; inBuild: boolean; tables: string[]; present: string[]; migration: string | null; oldNames?: string[] };
export type CurrentInstallation = { mailflare: string; apps: InstalledApp[]; plugins: { id: string; version: string; enabled: boolean; oldNames?: string[] }[]; fingerprint: string };

const num = (part: string) => Number.parseInt(part, 10) || 0;
/** Negative when `a` is older than `b`; versions are dotted numbers, a missing part is 0. */
export function compareVersions(a: string, b: string): number {
	const left = a.split(/[.-]/).map(num);
	const right = b.split(/[.-]/).map(num);
	for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
		const difference = (left[index] ?? 0) - (right[index] ?? 0);
		if (difference) return difference;
	}
	return 0;
}

const cancel: PreviewOption = { id: "cancel", label: "Cancel" };

export function buildRestorePreview(input: { document: DatabaseBackupDocument; current: CurrentInstallation; files?: PreviewFiles[]; digest: string }): RestorePreview {
	const { document, current } = input;
	const header = document.header ?? null;
	const apps: PreviewApp[] = [];
	const conflicts: PreviewConflict[] = [];
	for (const app of current.apps) {
		const rows = app.tables.reduce((total, table) => total + (document.tables[table]?.length ?? 0), 0);
		// A backup written before a plugin changed its id names it by the old one.
		const fromBackup = header?.plugins.find((plugin) => plugin.id === app.id || app.oldNames?.includes(plugin.id));
		if (!rows) {
			apps.push({ id: app.id, name: app.name, action: "restore", reason: null, rows });
			continue;
		}
		const missingTables = app.tables.some((table) => !app.present.includes(table));
		const noTables = app.present.length === 0;
		if (!app.inBuild || !app.enabled || missingTables) {
			const why = !app.inBuild ? "is not installed" : missingTables ? "has no data tables here (its data was removed, or its migrations are pending)" : "is switched off";
			// Skipping keeps this installation's rows only when there are none to keep: restoring other tables deletes accounts, and their rows go with them.
			const options: PreviewOption[] = [
				{ id: "fix-first", label: missingTables || !app.inBuild ? `Install or switch on ${app.name}, then restore again` : `Switch on ${app.name}, then restore again`, recommended: true },
				// Only an app with no data tables can be skipped: restoring the other tables deletes accounts first, and rows of a skipped app that still exist would go with them.
				...(missingTables ? (noTables ? [{ id: "skip-app" as const, label: `Restore the rest and skip ${app.name}` }] : []) : [{ id: "restore-anyway" as const, label: `Restore ${app.name}'s data too${app.enabled ? "" : ", and leave the app off"}` }]),
				cancel,
			];
			conflicts.push({ id: `app-unavailable:${app.id}`, appId: app.id, kind: "app-unavailable", message: `The backup holds ${rows} ${rows === 1 ? "row" : "rows"} for ${app.name}, which ${why}.`, options });
			apps.push({ id: app.id, name: app.name, action: "skip", reason: `${app.name} ${why}`, rows });
		} else apps.push({ id: app.id, name: app.name, action: "restore", reason: null, rows });
		if (fromBackup) {
			if (compareVersions(fromBackup.version, app.version) > 0 || (fromBackup.migration && app.migration !== null && fromBackup.migration > app.migration)) {
				conflicts.push({ id: `newer:${app.id}`, appId: app.id, kind: "newer", message: `The backup was made with ${app.name} ${fromBackup.version}${fromBackup.migration ? ` (migration ${fromBackup.migration})` : ""}; this installation has ${app.version}${app.migration ? ` (migration ${app.migration})` : ""}.`, options: [{ id: "fix-first", label: `Update ${app.name}, then restore again`, recommended: true }, { id: "drop-fields", label: "Restore anyway and drop the fields this version does not have" }, cancel] });
			} else if (compareVersions(fromBackup.version, app.version) < 0 || (fromBackup.migration !== null && app.migration !== null && fromBackup.migration < app.migration)) {
				conflicts.push({ id: `older:${app.id}`, appId: app.id, kind: "older", message: `The backup was made with ${app.name} ${fromBackup.version}; this installation has ${app.version}.`, options: [{ id: "migrate-after", label: "Restore, then run the pending migrations (automatic)", recommended: true }, cancel] });
			}
		}
	}
	if (header) {
		if (compareVersions(header.mailflare, current.mailflare) > 0) conflicts.push({ id: "newer:core", appId: null, kind: "newer", message: `The backup was made on Mailflare ${header.mailflare}; this installation is ${current.mailflare}.`, options: [{ id: "fix-first", label: "Update Mailflare, then restore again", recommended: true }, { id: "drop-fields", label: "Restore anyway and drop the fields this version does not have" }, cancel] });
		else if (compareVersions(header.mailflare, current.mailflare) < 0) conflicts.push({ id: "older:core", appId: null, kind: "older", message: `The backup was made on Mailflare ${header.mailflare}; this installation is ${current.mailflare}.`, options: [{ id: "migrate-after", label: "Restore, then run the pending migrations (automatic)", recommended: true }, cancel] });
	}
	for (const file of input.files ?? []) {
		if (!file.missing.length) continue;
		const app = current.apps.find((item) => item.id === file.appId);
		conflicts.push({ id: `files-missing:${file.appId}`, appId: file.appId, kind: "files-missing", message: `${file.missing.length} of ${file.checked} stored files that ${app?.name ?? file.appId} refers to are missing from storage${file.truncated ? " (only a sample was checked)" : ""}.`, options: [{ id: "restore-list-missing", label: "Restore and list the missing files", recommended: true }, cancel] });
	}
	const stateChanges: PreviewStateChange[] = [];
	for (const saved of header?.plugins ?? []) {
		const now = current.plugins.find((plugin) => plugin.id === saved.id || plugin.oldNames?.includes(saved.id));
		if (now && now.enabled !== saved.enabled) stateChanges.push({ id: saved.id, backup: saved.enabled, current: now.enabled });
	}
	return { token: `${current.fingerprint}.${input.digest}`, createdAt: document.createdAt, header, versionsUnknown: !header, scopeApp: document.scope?.app ?? null, apps, conflicts, stateChanges, files: input.files ?? [] };
}

/** Conflicts the admin has not answered with an option that lets the restore go ahead. */
export function unresolvedConflicts(preview: RestorePreview, choices: RestoreChoices): PreviewConflict[] {
	return preview.conflicts.filter((conflict) => {
		// Restoring one app touches that app's section only: other apps' conflicts do not matter.
		if (choices.onlyApp && conflict.appId && conflict.appId !== choices.onlyApp) return false;
		const picked = choices.decisions?.[conflict.id];
		if (!picked || picked === "cancel" || picked === "fix-first") return true;
		return !conflict.options.some((option) => option.id === picked);
	});
}

/** Apps whose section is left out of the restore: the admin chose to skip them. */
export function skippedApps(preview: RestorePreview, choices: RestoreChoices): string[] {
	return preview.conflicts.filter((conflict) => conflict.kind === "app-unavailable" && conflict.appId && choices.decisions?.[conflict.id] === "skip-app").map((conflict) => conflict.appId as string);
}

/** Whether the admin accepted dropping fields the target lacks. */
export const dropsFields = (choices: RestoreChoices) => Object.entries(choices.decisions ?? {}).some(([id, option]) => id.startsWith("newer:") && option === "drop-fields");
export const runsMigrationsAfter = (choices: RestoreChoices) => Object.entries(choices.decisions ?? {}).some(([id, option]) => id.startsWith("older:") && option === "migrate-after");
