import { NextResponse } from "next/server";
import { assertPrimaryAdmin } from "@/lib/auth/admin";
import { requireUser } from "@/lib/auth/cookies";
import { previewUploadedBackup } from "@/lib/backups/restore-service";
import { getEnv } from "@/lib/cloudflare";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { MAX_UPLOAD_BYTES, resolveUploadedRequest } from "@/lib/uploads/direct";

/** Dry run: what restoring this file would do, and every conflict with its options. Changes nothing. */
export async function POST(request: Request) {
	const env = getEnv();
	try {
		const user = await requireUser(env, request);
		assertPrimaryAdmin(user);
		if (!hasValidSessionMutationOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
		const form = await (await resolveUploadedRequest(env, request, user.id, MAX_UPLOAD_BYTES)).formData();
		const file = form.get("backup");
		if (!(file instanceof File)) return NextResponse.json({ error: "Choose a backup file" }, { status: 400 });
		return NextResponse.json({ preview: await previewUploadedBackup(env, await file.arrayBuffer()) });
	} catch (error) {
		return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to read the backup" }, { status: 400 });
	}
}
