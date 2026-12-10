import { requireSessionUser } from "@/lib/api/auth";
import { isPrimaryAdmin } from "@/lib/auth/admin";
import { getEnv } from "@/lib/cloudflare";
import { BACKUP_TABLES, exportAppRecords } from "@/lib/backups/export";
import catalogJson from "@/plugins/catalog.json";
import type { PluginCatalog } from "@/lib/plugins/list-types";

const catalog = catalogJson as unknown as PluginCatalog;

/** Downloads one app's data as a backup file of its own, to keep before removing the app. Restore it from Admin → Backups. */
export async function GET(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	if (!isPrimaryAdmin(auth.user)) return Response.json({ error: "Only the primary administrator can manage plugins" }, { status: 403 });
	const id = new URL(request.url).searchParams.get("id") ?? "";
	const entry = catalog.available.find((plugin) => plugin.id === id && plugin.kind === "app" && plugin.tables?.length);
	const tables = (entry?.tables ?? []).filter((table) => BACKUP_TABLES.includes(table));
	if (!entry || !tables.length) return Response.json({ error: "This plugin keeps no data of its own" }, { status: 404 });
	try {
		const body = await exportAppRecords(env.DB_PRIMARY ?? env.DB, id, tables);
		return new Response(body as unknown as BodyInit, { headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="mailflare-${id}-data.json"`, "Cache-Control": "no-store" } });
	} catch (error) {
		return Response.json({ error: error instanceof Error ? error.message : "Could not export the data" }, { status: 500 });
	}
}
