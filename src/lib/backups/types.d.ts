export type BackupScheduleType = "daily" | "weekly" | "monthly";
export type BackupTableGroupId = "accounts" | "mail" | "automation" | "assistant" | "drive" | "system";

/** A table name. Which tables exist comes from the system list and each app's `mailflare.tables` (`tables.ts`). */
export type DatabaseBackupTable = string;
export type DatabaseRecord = Record<string, string | number | null>;
export type BackupHeaderPlugin = { id: string; version: string; enabled: boolean; migration: string | null };
/** What made the backup. Missing in backups from before it was written: their versions are unknown. */
export type BackupHeader = { mailflare: string; plugins: BackupHeaderPlugin[] };
/** Object-storage keys an app's rows refer to. `keys` stops at `limit`; `count` is the real number. */
export type BackupFileKeys = { count: number; keys: string[]; truncated: boolean };
export type DatabaseBackupDocument = { format: "mailflare-database-backup"; version: 1 | 2; createdAt: string; header?: BackupHeader; /** Set when the document holds one app's tables only. */ scope?: { app: string }; files?: Record<string, BackupFileKeys>; includedTables?: DatabaseBackupTable[]; tables: Partial<Record<DatabaseBackupTable, DatabaseRecord[]>>; };


export type RestoreOptions = {
	bucket: R2Bucket;
	now?: Date;
	maxQueries?: number;
	onSafetyBackup?: (key: string) => Promise<void>;
	/** Tables left out of the restore (an app the admin chose to skip). */
	skipTables?: string[];
	/** Restore only these tables (one app's section); the rest of the database is untouched. */
	onlyTables?: string[];
	/** Drop columns of the backup that this database does not have, in every table. */
	dropUnknownColumns?: boolean;
	/** Keep this installation's plugin on/off states, except these ids, whose state comes from the backup. */
	keepStates?: { useBackup: string[] };
};

export type RestoreResult = { safetyBackupKey: string };
