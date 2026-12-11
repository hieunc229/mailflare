import { isMissingTableError } from "@/lib/database-errors";
import { PluginChangeError } from "./admin";

/** The response for a failed plugin change; unexpected errors keep propagating. */
export function pluginChangeFailure(error: unknown): Response {
	if (error instanceof PluginChangeError) return Response.json({ error: error.message }, { status: error.status });
	if (isMissingTableError(error)) return Response.json({ error: "Apply pending database migrations first", code: "MIGRATION_REQUIRED" }, { status: 409 });
	throw error;
}
