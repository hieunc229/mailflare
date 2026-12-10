import { and, asc, gt, isNotNull } from "drizzle-orm";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { messageAttachments, messages } from "@mailflare/plugin-sdk/host/db/schema";
import { isMissingTableError } from "@mailflare/plugin-sdk/host/lib/database-errors";

const PAGE = 500;
const MAX_PAGES = 4000;
/** Objects Email keeps outside the message rows, by prefix. */
const PREFIXES = ["jmap-uploads/", "import-jobs/"];

async function deleteKeyed(env: CloudflareEnv, pick: (after: string) => Promise<{ id: string; key: string | null }[]>): Promise<void> {
	let after = "";
	for (let page = 0; page < MAX_PAGES; page += 1) {
		let rows: { id: string; key: string | null }[];
		try {
			rows = await pick(after);
		} catch (error) {
			if (isMissingTableError(error)) return;
			throw error;
		}
		if (!rows.length) return;
		await env.BUCKET.delete(rows.flatMap((row) => (row.key ? [row.key] : [])));
		after = rows[rows.length - 1].id;
	}
}

/**
 * "Remove data" for Email: deletes the stored raw mail, attachments, uploads and import staging before the rows go, so no
 * object is left without a row that names it. A failure stops the removal with every row still in place.
 */
export async function removeAllMailFiles(env: CloudflareEnv): Promise<void> {
	const db = getDb(env);
	await deleteKeyed(env, (after) => db.select({ id: messages.id, key: messages.rawR2Key }).from(messages).where(and(gt(messages.id, after), isNotNull(messages.rawR2Key))).orderBy(asc(messages.id)).limit(PAGE));
	await deleteKeyed(env, (after) => db.select({ id: messageAttachments.id, key: messageAttachments.r2Key }).from(messageAttachments).where(and(gt(messageAttachments.id, after), isNotNull(messageAttachments.r2Key))).orderBy(asc(messageAttachments.id)).limit(PAGE));
	for (const prefix of PREFIXES) {
		for (let page = 0; page < MAX_PAGES; page += 1) {
			const listed = await env.BUCKET.list({ prefix, limit: 1000 });
			if (!listed.objects.length) break;
			await env.BUCKET.delete(listed.objects.map((object) => object.key));
		}
	}
}
