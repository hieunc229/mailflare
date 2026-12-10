import { hashApiKey, timingSafeEqualText } from "@/lib/api-keys";
import { isExternalDatabase } from "@/db/external";
import { isUniqueConstraintError } from "@/lib/database-errors";
import { isNodeRuntime } from "@/lib/runtime";
import { PRE_RESTORE_BACKUP_PREFIX, restoreDatabaseRecords, restoreSafetyBackupRecords } from "./export";
import type { RestoreOptions, RestoreResult } from "./types";

const RESTORE_ID = "database";
const D1_RESTORE_QUERY_LIMIT = 1000;

function restoreQueryLimit(env: CloudflareEnv, db: D1Database): number | undefined {
	return isExternalDatabase(db) || isNodeRuntime(env) ? undefined : D1_RESTORE_QUERY_LIMIT;
}

export function getBackupRecoverySecret(env: CloudflareEnv): string | undefined {
	const secret = env.BACKUP_RECOVERY_SECRET?.trim();
	return secret && secret.length >= 32 && secret.length <= 256 ? secret : undefined;
}

export async function matchesBackupRecoverySecret(env: CloudflareEnv, submitted: FormDataEntryValue | null): Promise<boolean> {
	const secret = getBackupRecoverySecret(env);
	if (!secret || typeof submitted !== "string" || submitted.length > 256) return false;
	return timingSafeEqualText(await hashApiKey(secret), await hashApiKey(submitted));
}

export async function restoreUploadedBackup(env: CloudflareEnv, content: ArrayBuffer, extra: Partial<RestoreOptions> = {}): Promise<RestoreResult> {
	const db = env.DB_PRIMARY ?? env.DB;
	try {
		await db.prepare("INSERT INTO backup_restore_state (id, status) VALUES (?, 'restoring')").bind(RESTORE_ID).run();
	} catch (error) {
		if (!isUniqueConstraintError(error)) throw error;
		throw new Error("A restore is already running or needs recovery.");
	}

	let safetyBackupKey: string | undefined;
	let result: RestoreResult;
	try {
		result = await restoreDatabaseRecords(db, content, {
			...extra,
			bucket: env.BUCKET,
			maxQueries: restoreQueryLimit(env, db),
			onSafetyBackup: async (key) => {
				await db.prepare("UPDATE backup_restore_state SET safety_backup_key = ? WHERE id = ?").bind(key, RESTORE_ID).run();
				safetyBackupKey = key;
			},
		});
	} catch (error) {
		if (safetyBackupKey) {
			await db.prepare("UPDATE backup_restore_state SET status = 'failed' WHERE id = ?").bind(RESTORE_ID).run();
		} else {
			await db.prepare("DELETE FROM backup_restore_state WHERE id = ?").bind(RESTORE_ID).run();
		}
		throw error;
	}
	await db.prepare("DELETE FROM backup_restore_state WHERE id = ?").bind(RESTORE_ID).run();
	return result;
}

export async function recoverFailedBackup(env: CloudflareEnv): Promise<boolean> {
	const db = env.DB_PRIMARY ?? env.DB;
	const key = await db.prepare("SELECT safety_backup_key FROM backup_restore_state WHERE id = ? AND status = 'failed'").bind(RESTORE_ID).first<string>("safety_backup_key");
	if (!key || !key.startsWith(`${PRE_RESTORE_BACKUP_PREFIX}/`)) return false;

	const claimed = await db.prepare("UPDATE backup_restore_state SET status = 'recovering' WHERE id = ? AND status = 'failed' AND safety_backup_key = ?").bind(RESTORE_ID, key).run();
	if (!claimed.meta.changes) return false;
	try {
		await restoreSafetyBackupRecords(db, env.BUCKET, key, restoreQueryLimit(env, db));
	} catch (error) {
		await db.prepare("UPDATE backup_restore_state SET status = 'failed' WHERE id = ?").bind(RESTORE_ID).run();
		throw error;
	}
	await db.prepare("DELETE FROM backup_restore_state WHERE id = ?").bind(RESTORE_ID).run();
	return true;
}
