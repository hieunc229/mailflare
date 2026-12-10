import { and, eq, ne, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { folders } from "@mailflare/plugin-sdk/host/db/schema";
import { requireSessionUser } from "@mailflare/plugin-sdk/host/lib/api/auth";
import { requireUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { newId } from "@mailflare/plugin-sdk/host/lib/ids";
import { folderSchema, folderUpdateSchema } from "@mailflare/plugin-sdk/host/lib/validators";
import { getFolderForMailbox, getMailboxFolderAccess, listFoldersForMailbox } from "./utils";
import { readJsonObject } from "@mailflare/plugin-sdk/host/lib/http/request";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

async function getHandler(request: Request) {
	const env = getEnv();
	const user = await requireUser(env, request);
	const url = new URL(request.url);
	const mailboxId = url.searchParams.get("mailboxId");
	if (!mailboxId) {
		return NextResponse.json({ folders: [] });
	}

	const db = getDb(env);
	const access = await getMailboxFolderAccess(db, user, mailboxId);
	if (!access) {
		return NextResponse.json({ error: "Mailbox not found" }, { status: 404 });
	}

	const rows = await listFoldersForMailbox(db, mailboxId);
	return NextResponse.json({ folders: rows });
}

async function postHandler(request: Request) {
	const env = getEnv();
	const user = await requireUser(env, request);
	const parsed = folderSchema.safeParse(await readJsonObject(request));
	if (!parsed.success) {
		return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
	}

	const db = getDb(env);
	const access = await getMailboxFolderAccess(db, user, parsed.data.mailboxId);
	if (!access?.canManage) {
		return NextResponse.json({ error: "Mailbox not found" }, { status: 404 });
	}

	const name = parsed.data.name.trim();
	const [existing] = await db
		.select()
		.from(folders)
		.where(and(eq(folders.mailboxId, parsed.data.mailboxId), sql`lower(${folders.name}) = ${name.toLowerCase()}`))
		.limit(1);
	if (existing) {
		return NextResponse.json({ error: "Label already exists" }, { status: 409 });
	}

	const id = newId("fld");
	await db.insert(folders).values({
		id,
		userId: access.mailboxUserId,
		mailboxId: parsed.data.mailboxId,
		name,
		color: parsed.data.color,
	});

	return NextResponse.json({ id, mailboxId: parsed.data.mailboxId, name, color: parsed.data.color });
}

async function patchHandler(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	const parsed = folderUpdateSchema.safeParse(await readJsonObject(request));
	if (!parsed.success) {
		return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
	}

	const { id, mailboxId, name, color } = parsed.data;
	const db = getDb(env);
	const access = await getMailboxFolderAccess(db, auth.user, mailboxId);
	if (!access?.canManage) {
		return NextResponse.json({ error: "Mailbox not found" }, { status: 404 });
	}
	if (!(await getFolderForMailbox(db, id, mailboxId))) {
		return NextResponse.json({ error: "Folder not found" }, { status: 404 });
	}

	const [existing] = await db
		.select({ id: folders.id })
		.from(folders)
		.where(and(eq(folders.mailboxId, mailboxId), sql`lower(${folders.name}) = ${name.toLowerCase()}`, ne(folders.id, id)))
		.limit(1);
	if (existing) {
		return NextResponse.json({ error: "Label already exists" }, { status: 409 });
	}

	await db.update(folders).set({ name, color }).where(and(eq(folders.id, id), eq(folders.mailboxId, mailboxId)));

	return NextResponse.json({ id, mailboxId, name, color });
}

/** Deletes a label. Full access is required; the foreign key takes it off every conversation. */
async function deleteHandler(request: Request) {
	const env = getEnv();
	const user = await requireUser(env, request);
	const id = new URL(request.url).searchParams.get("id");
	if (!id) return NextResponse.json({ error: "Label is required" }, { status: 400 });

	const db = getDb(env);
	const [folder] = await db.select().from(folders).where(eq(folders.id, id)).limit(1);
	if (!folder) return NextResponse.json({ error: "Label not found" }, { status: 404 });
	const access = await getMailboxFolderAccess(db, user, folder.mailboxId);
	if (!access?.canManage) return NextResponse.json({ error: "Label not found" }, { status: 404 });
	await db.delete(folders).where(eq(folders.id, id));
	return NextResponse.json({ id });
}

export const GET = appGate("app-email", getHandler);
export const POST = appGate("app-email", postHandler);
export const PATCH = appGate("app-email", patchHandler);
export const DELETE = appGate("app-email", deleteHandler);
