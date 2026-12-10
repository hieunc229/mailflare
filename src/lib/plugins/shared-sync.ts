import { and, eq, like } from "drizzle-orm";
import { getDb } from "@/db";
import { davChanges, davCollections, davSyncState } from "@/db/schema";
import { isMissingTableError } from "@/lib/database-errors";
import { SHARED_SYNC_ROWS } from "./data-utils";

/** Clears the app's rows in the shared DAV tables so a phone resyncs from empty. Tolerates tables that are not there. */
export async function clearSharedSyncRows(env: CloudflareEnv, id: string): Promise<void> {
	const shared = SHARED_SYNC_ROWS[id];
	if (!shared) return;
	const db = getDb(env);
	const prefix = `${shared.collectionPrefix}%`;
	for (const run of [
		() => db.delete(davChanges).where(like(davChanges.collectionId, prefix)),
		() => db.delete(davSyncState).where(like(davSyncState.collectionId, prefix)),
		() => db.delete(davCollections).where(and(eq(davCollections.kind, shared.kind), like(davCollections.id, prefix))),
	]) {
		try {
			await run();
		} catch (error) {
			if (!isMissingTableError(error)) throw error;
		}
	}
}

