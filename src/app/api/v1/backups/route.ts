import { authenticateAdminApiKey } from "@/lib/api/admin-auth";
import { isPrimaryAdmin } from "@/lib/auth/admin";
import type { SessionUser } from "@/lib/auth/types";
import { getEnv } from "@/lib/cloudflare";
import { listBackups } from "@/lib/backups/service";

/** The backups this installation made and kept. */
export async function GET(request: Request) {
	const env = getEnv();
	const auth = await authenticateAdminApiKey(env, request, "backups");
	if (!auth) return Response.json({ error: "Unauthorized" }, { status: 401 });
	if (!isPrimaryAdmin(auth.user as unknown as SessionUser)) return Response.json({ error: "Only the primary administrator can manage backups" }, { status: 403 });
	const rows = await listBackups(env);
	return Response.json({ backups: rows.map(({ id, status, trigger, size, createdAt, completedAt }) => ({ id, status, trigger, size, createdAt, completedAt })) });
}
