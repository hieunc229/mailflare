import { and, inArray, lt, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { webhookDeliveries } from "@/db/schema";

export const WEBHOOK_DELIVERY_RETENTION_DAYS = 30;
/** Under D1's 100 bound parameters per statement. */
const BATCH_SIZE = 90;
/** Bounds one run; the next day continues a large backlog. */
const MAX_BATCHES = 50;

/**
 * Deletes finished deliveries (delivered, failed, exhausted) older than the retention window.
 * Pending and retrying rows are kept: they may still be attempted. Returns the rows deleted.
 */
export async function purgeOldWebhookDeliveries(env: CloudflareEnv, now = new Date()): Promise<number> {
	const db = getDb(env);
	const cutoff = new Date(now.getTime() - WEBHOOK_DELIVERY_RETENTION_DAYS * 86_400_000);
	const finishedBeforeCutoff = and(inArray(webhookDeliveries.status, ["delivered", "failed", "exhausted"]), lt(webhookDeliveries.createdAt, cutoff));
	let deleted = 0;
	for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
		const old = await db
			.select({ id: webhookDeliveries.id })
			.from(webhookDeliveries)
			.where(finishedBeforeCutoff)
			.limit(BATCH_SIZE);
		if (old.length === 0) break;
		// A delivery may have been put back on the retry queue after the select.
		const eligible = and(finishedBeforeCutoff, inArray(webhookDeliveries.id, old.map((row) => row.id)));
		const result = await db.run(sql`delete from ${webhookDeliveries} where ${eligible}`);
		deleted += result.meta.changes;
		if (old.length < BATCH_SIZE) break;
	}
	return deleted;
}
