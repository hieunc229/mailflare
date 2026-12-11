import { authenticateAdminApiKey } from "@/lib/api/admin-auth";
import { isPrimaryAdmin } from "@/lib/auth/admin";
import type { SessionUser } from "@/lib/auth/types";
import { getEnv } from "@/lib/cloudflare";
import { createAuditLog } from "@/lib/mailboxes/audit";
import { loadStoredBackup, previewUploadedBackup, restoreRefusal, restoreWithChoices } from "@/lib/backups/restore-service";
import type { RestoreChoices } from "@/lib/backups/preview";

/**
 * `{ backupId, preview: true }` returns the preview. Without `preview`, `choices` (the preview's `token`, one option per
 * conflict in `decisions`, `useBackupStates`, `onlyApp`) restores; a conflict without a usable answer is a 409 with
 * the preview and nothing changes. There are no defaults for conflicts.
 */
export async function POST(request: Request) {
	const env = getEnv();
	const auth = await authenticateAdminApiKey(env, request, "backups");
	if (!auth) return Response.json({ error: "Unauthorized" }, { status: 401 });
	if (!isPrimaryAdmin(auth.user as unknown as SessionUser)) return Response.json({ error: "Only the primary administrator can manage backups" }, { status: 403 });
	const body = (await request.json().catch(() => null)) as { backupId?: string; preview?: boolean; choices?: RestoreChoices } | null;
	if (!body?.backupId || typeof body.backupId !== "string") return Response.json({ error: "backupId is required" }, { status: 400 });
	try {
		const content = await loadStoredBackup(env, body.backupId);
		if (!content) return Response.json({ error: "Backup not found" }, { status: 404 });
		if (body.preview) return Response.json({ preview: await previewUploadedBackup(env, content) });
		const done = await restoreWithChoices(env, content, body.choices ?? {});
		await createAuditLog(env, { action: "backup.restored", metadata: { safetyBackupKey: done.safetyBackupKey, actorUserId: auth.userId, surface: "api" } }).catch((error) => console.error("Restore audit entry failed", error));
		return Response.json({ ok: true, ...done });
	} catch (error) {
		const refusal = restoreRefusal(error);
		if (refusal) return Response.json(refusal.body, { status: refusal.status });
		return Response.json({ error: error instanceof Error ? error.message : "Failed to restore backup" }, { status: 400 });
	}
}
