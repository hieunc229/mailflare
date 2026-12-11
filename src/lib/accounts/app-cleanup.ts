import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { isMissingTableError } from "@/lib/database-errors";
import { calendarEvents, driveItems, mailboxes, messageAttachments, messages } from "@/db/schema";
import { deleteDriveItems } from "@/lib/drive/access";
import { deleteUnreferencedObjects } from "@/lib/drive/shared-objects";
import { driveObjectKey } from "@/lib/drive/utils";
import { newId } from "@/lib/ids";
import { removeMailboxDomainRouting } from "@/lib/mailboxes/domain-addresses";

/*
 * What each app does about an account event. The apps register these through `account.events`
 * (packages/plugin-app-*), the system only fires the event (src/lib/apps/registers.ts).
 */

const CHUNK = 50;

function chunks<T>(items: T[], size = CHUNK): T[][] {
	const out: T[][] = [];
	for (let index = 0; index < items.length; index += size) out.push(items.slice(index, index + size));
	return out;
}

/** Email: mail routing rules, raw messages and attachment objects of the account's mailboxes. */
export async function cleanupEmailData(env: CloudflareEnv, userId: string): Promise<void> {
	const db = getDb(env);
	const owned = await db.select().from(mailboxes).where(eq(mailboxes.userId, userId));
	for (const mailbox of owned) {
		try {
			await removeMailboxDomainRouting(env, db, mailbox);
		} catch (error) {
			console.error("Account purge: could not remove routing", { mailboxId: mailbox.id, error });
		}
	}
	for (const mailbox of owned) {
		const raw = await db.select({ key: messages.rawR2Key }).from(messages).where(and(eq(messages.mailboxId, mailbox.id), isNotNull(messages.rawR2Key)));
		const attachments = await db.select({ id: messageAttachments.id, key: messageAttachments.r2Key }).from(messageAttachments).innerJoin(messages, eq(messages.id, messageAttachments.messageId)).where(eq(messages.mailboxId, mailbox.id));
		const rawKeys = raw.map((row) => row.key).filter((key): key is string => !!key);
		for (const group of chunks(rawKeys, 500)) await env.BUCKET.delete(group);
		// Another user's Drive item may share an attachment object.
		await deleteUnreferencedObjects(env, db, attachments.map((row) => row.key), { attachmentIds: attachments.map((row) => row.id) });
	}
}

/** Drive: the account's files and folders, with the stored objects nobody else references. */
export async function cleanupDriveData(env: CloudflareEnv, userId: string): Promise<void> {
	const db = getDb(env);
	const rootItems = await db.select().from(driveItems).where(and(eq(driveItems.ownerId, userId), isNull(driveItems.parentId)));
	if (rootItems.length) await deleteDriveItems(env, rootItems);
}

/**
 * Drive, for "Remove data": every account's files, with the stored objects nobody else references, before the tables go.
 * Stops when a round removes nothing more (rows that cannot be reached from a top-level folder stay for the table drop).
 */
export async function cleanupAllDriveData(env: CloudflareEnv): Promise<void> {
	const db = getDb(env);
	let previous = "";
	for (let round = 0; round < 2000; round += 1) {
		let owners: string[];
		try {
			owners = (await db.selectDistinct({ id: driveItems.ownerId }).from(driveItems).limit(50)).map((row) => row.id).sort();
		} catch (error) {
			// Already removed.
			if (isMissingTableError(error)) return;
			throw error;
		}
		const key = owners.join(",");
		if (!owners.length || key === previous) return;
		previous = key;
		for (const ownerId of owners) await cleanupDriveData(env, ownerId);
	}
}

/**
 * Drive: hands the files (documents included) to another account. Items that sat at the top level go into a folder on the
 * receiving account so they do not mix with its own files.
 */
export async function transferDriveData(env: CloudflareEnv, fromId: string, fromName: string, toId: string): Promise<void> {
	const db = getDb(env);
	const items = await db.select().from(driveItems).where(eq(driveItems.ownerId, fromId));
	if (!items.length) return;
	// Stored objects are keyed by owner unless the row records its key, so pin the key before the owner changes.
	for (const row of items) {
		if (row.kind === "file" && !row.r2Key) await db.update(driveItems).set({ r2Key: driveObjectKey(fromId, row.id) }).where(eq(driveItems.id, row.id));
	}
	const folderId = newId();
	await db.insert(driveItems).values({ id: folderId, ownerId: toId, parentId: null, kind: "folder", name: `Files from ${fromName}`.slice(0, 255) });
	const rootIds = items.filter((row) => !row.parentId).map((row) => row.id);
	for (const ids of chunks(rootIds)) await db.update(driveItems).set({ parentId: folderId }).where(inArray(driveItems.id, ids));
	await db.update(driveItems).set({ ownerId: toId }).where(and(eq(driveItems.ownerId, fromId), isNull(driveItems.uploadId)));
}

/** Calendar: hands the account's events to another account. */
export async function transferCalendarData(env: CloudflareEnv, fromId: string, toId: string): Promise<void> {
	await getDb(env).update(calendarEvents).set({ userId: toId }).where(eq(calendarEvents.userId, fromId));
}
