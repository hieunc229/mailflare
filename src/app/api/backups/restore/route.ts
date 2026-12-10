import { NextResponse } from "next/server";
import { assertPrimaryAdmin } from "@/lib/auth/admin";
import { requireUser } from "@/lib/auth/cookies";
import { restoreRefusal, restoreWithChoices } from "@/lib/backups/restore-service";
import type { RestoreChoices } from "@/lib/backups/preview";
import { createAuditLog } from "@/lib/mailboxes/audit";
import { getEnv } from "@/lib/cloudflare";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { MAX_UPLOAD_BYTES, resolveUploadedRequest } from "@/lib/uploads/direct";

export async function POST(request: Request) {
	const env = getEnv();
	try {
		const user = await requireUser(env, request);
		assertPrimaryAdmin(user);
		if (!hasValidSessionMutationOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
		const form = await (await resolveUploadedRequest(env, request, user.id, MAX_UPLOAD_BYTES)).formData();
		const file = form.get("backup");
		if (!(file instanceof File)) return NextResponse.json({ error: "Choose a backup file" }, { status: 400 });
		// The choices come from the preview screen; a restore with a conflict they do not answer is refused with the preview.
		let choices: RestoreChoices = {};
		const rawChoices = form.get("choices");
		if (typeof rawChoices === "string" && rawChoices) {
			try { choices = JSON.parse(rawChoices) as RestoreChoices; } catch { return NextResponse.json({ error: "choices is not valid JSON" }, { status: 400 }); }
		}
		const { safetyBackupKey, migrations, missingFiles } = await restoreWithChoices(env, await file.arrayBuffer(), choices);
		console.info("Backup restored", { safetyBackupKey, actor: user.id });
		// The restore replaced the audit log too, so this entry lands in the restored data; best effort, the key is also in the response and the log above.
		await createAuditLog(env, { action: "backup.restored", metadata: { safetyBackupKey, actorUserId: user.id } }).catch((error) => console.error("Restore audit entry failed", error));
		return NextResponse.json({ ok: true, safetyBackupKey, migrations, missingFiles });
	} catch (error) {
		const refusal = restoreRefusal(error);
		if (refusal) return NextResponse.json(refusal.body, { status: refusal.status });
		const message = error instanceof Error ? error.message : "Failed to restore backup";
		return NextResponse.json({ error: message }, { status: 400 });
	}
}
