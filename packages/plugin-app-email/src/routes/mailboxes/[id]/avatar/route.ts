import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { domains, mailboxes, users } from "@mailflare/plugin-sdk/host/db/schema";
import { requireUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { getAvatarImageResponse, getOptimizedAvatarFiles, storeAvatarImages } from "@mailflare/plugin-sdk/host/lib/avatar-images";
import { getMailboxSettingsAccess } from "@mailflare/plugin-sdk/host/lib/mailboxes/settings-access";
import { avatarKeyFor } from "@mailflare/plugin-sdk/host/app/api/profile/avatar/utils";
import { tracksAccountIdentity } from "@mailflare/plugin-sdk/host/lib/profile/identity-utils";
import { syncPersonalIdentity } from "@mailflare/plugin-sdk/host/lib/profile/sync";
import type { MailboxAvatarRouteParams } from "./types";
import { mailboxAvatarKeyFor } from "./utils";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

async function getHandler(request: Request, { params }: MailboxAvatarRouteParams) {
	const { id } = await params;
	const env = getEnv();
	const user = await requireUser(env, request);
	const db = getDb(env);
	const access = await getMailboxSettingsAccess(env, user, id);
	if (!access?.canRead) return new Response("Not found", { status: 404 });

	const [mailbox] = await db
		.select({
			avatarKey: mailboxes.avatarKey,
			type: mailboxes.type,
			localPart: mailboxes.localPart,
			hostname: domains.hostname,
			ownerEmail: users.email,
			ownerAvatarKey: users.avatarKey,
		})
		.from(mailboxes)
		.innerJoin(domains, eq(mailboxes.domainId, domains.id))
		.innerJoin(users, eq(mailboxes.userId, users.id))
		.where(eq(mailboxes.id, id))
		.limit(1);
	const avatarKey = mailbox && tracksAccountIdentity(mailbox, mailbox.ownerEmail)
		? mailbox.ownerAvatarKey
		: mailbox?.avatarKey;
	if (!avatarKey) return new Response("Not found", { status: 404 });

	return getAvatarImageResponse(request, env.BUCKET, avatarKey);
}

async function postHandler(request: Request, { params }: MailboxAvatarRouteParams) {
	const { id } = await params;
	const env = getEnv();
	const user = await requireUser(env, request);
	const db = getDb(env);
	const access = await getMailboxSettingsAccess(env, user, id);
	if (!access?.canManage) {
		return NextResponse.json({ error: "Mailbox not found" }, { status: 404 });
	}

	let form: FormData;
	try {
		form = await request.formData();
	} catch {
		return NextResponse.json({ error: "Expected multipart form data" }, { status: 400 });
	}
	const images = getOptimizedAvatarFiles(form);
	if (!images) return NextResponse.json({ error: "A resized WebP image and preview are required" }, { status: 400 });

	const [mailbox] = await db
		.select({
			userId: mailboxes.userId,
			type: mailboxes.type,
			localPart: mailboxes.localPart,
			hostname: domains.hostname,
			ownerName: users.name,
			ownerEmail: users.email,
		})
		.from(mailboxes)
		.innerJoin(domains, eq(mailboxes.domainId, domains.id))
		.innerJoin(users, eq(mailboxes.userId, users.id))
		.where(eq(mailboxes.id, id))
		.limit(1);
	if (!mailbox) return NextResponse.json({ error: "Mailbox not found" }, { status: 404 });

	// The primary mailbox shares the account avatar; every other mailbox stores its own.
	const identity = tracksAccountIdentity(mailbox, mailbox.ownerEmail);
	const key = identity ? avatarKeyFor(mailbox.userId) : mailboxAvatarKeyFor(id);
	await storeAvatarImages(env.BUCKET, key, images.full, images.preview);
	if (identity) {
		await syncPersonalIdentity(db, {
			userId: mailbox.userId,
			name: mailbox.ownerName,
			avatarKey: key,
		});
	} else {
		await db.update(mailboxes).set({ avatarKey: key }).where(eq(mailboxes.id, id));
	}
	return NextResponse.json({ ok: true });
}

export const GET = appGate("app-email", getHandler);
export const POST = appGate("app-email", postHandler);
