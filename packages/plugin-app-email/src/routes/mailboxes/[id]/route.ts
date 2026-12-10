import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { mailboxes, users } from "@mailflare/plugin-sdk/host/db/schema";
import { requireUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { getMailboxSettingsAccess } from "@mailflare/plugin-sdk/host/lib/mailboxes/settings-access";
import { getProtectedMailboxId, PRIMARY_MAILBOX_DELETE_ERROR } from "@mailflare/plugin-sdk/host/lib/mailboxes/primary-mailbox";
import { ensureMailboxDomainRouting, removeMailboxDomainRouting } from "@mailflare/plugin-sdk/host/lib/mailboxes/domain-addresses";
import { isPrimaryMailbox, tracksAccountIdentity } from "@mailflare/plugin-sdk/host/lib/profile/identity-utils";
import { syncPersonalIdentity } from "@mailflare/plugin-sdk/host/lib/profile/sync";
import { updateMailboxSchema } from "@mailflare/plugin-sdk/host/lib/validators";
import type { MailboxRouteParams } from "@mailflare/plugin-sdk/host/app/api/mailboxes/[id]/types";
import { getMailboxUpdateValues, selectMailboxById } from "@mailflare/plugin-sdk/host/app/api/mailboxes/[id]/utils";
import { canManageUserAccount } from "@mailflare/plugin-sdk/host/lib/auth/admin";
import { hasValidSessionMutationOrigin } from "@mailflare/plugin-sdk/host/lib/auth/origin";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

async function getHandler(request: Request, { params }: MailboxRouteParams) {
	const { id } = await params;
	const env = getEnv();
	const user = await requireUser(env, request);
	const db = getDb(env);
	const access = await getMailboxSettingsAccess(env, user, id);
	if (!access?.canRead) {
		return NextResponse.json({ error: "Mailbox not found" }, { status: 404 });
	}
	const [mailbox] = await selectMailboxById(db, id);

	if (!mailbox) {
		return NextResponse.json({ error: "Mailbox not found" }, { status: 404 });
	}
	const { avatarKey, ownerName, ownerEmail, ownerAvatarKey, ...mailboxDetails } = mailbox;
	const identity = tracksAccountIdentity(mailbox, ownerEmail);

	return NextResponse.json({
		mailbox: {
			...mailboxDetails,
			displayName: identity ? ownerName : mailbox.displayName,
			hasAvatar: identity ? !!ownerAvatarKey : !!avatarKey,
			permission: access.permission,
			canManageSharing: user.role === "admin" && mailbox.type === "shared" && mailbox.userId === user.id,
			isPrimary: isPrimaryMailbox(mailbox, ownerEmail),
			isProtected: (await getProtectedMailboxId(db)) === mailbox.id,
		},
	});
}

async function patchHandler(request: Request, { params }: MailboxRouteParams) {
	const { id } = await params;
	const env = getEnv();
	const user = await requireUser(env, request);
	if (!hasValidSessionMutationOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
	const parsed = updateMailboxSchema.safeParse(await request.json());

	if (!parsed.success) {
		return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
	}

	const db = getDb(env);
	const access = await getMailboxSettingsAccess(env, user, id);
	const [existing] = await selectMailboxById(db, id);

	if (!existing || !access?.canManage) {
		return NextResponse.json({ error: "Mailbox not found" }, { status: 404 });
	}

	const updateValues = getMailboxUpdateValues(parsed.data, existing);
	const autoReplyStartAt = "autoReplyStartAt" in updateValues ? updateValues.autoReplyStartAt : existing.autoReplyStartAt;
	const autoReplyEndAt = "autoReplyEndAt" in updateValues ? updateValues.autoReplyEndAt : existing.autoReplyEndAt;
	if (autoReplyStartAt && autoReplyEndAt && autoReplyStartAt >= autoReplyEndAt) {
		return NextResponse.json({ error: "The auto-reply end must be after its start" }, { status: 400 });
	}
	// Only the primary mailbox carries the account name; renaming any other
	// mailbox writes to that mailbox alone.
	if (tracksAccountIdentity(existing, existing.ownerEmail) && "displayName" in parsed.data) {
		const name = parsed.data.displayName?.trim();
		if (!name) {
			return NextResponse.json({ error: "A valid account name is required" }, { status: 400 });
		}
		await syncPersonalIdentity(db, {
			userId: existing.userId,
			name,
			avatarKey: existing.ownerAvatarKey,
		});
		delete updateValues.displayName;
	}
	if (parsed.data.useAllDomains === true) {
		try {
			await ensureMailboxDomainRouting(env, db, {
				id: existing.id,
				domainId: existing.domainId,
				localPart: existing.localPart,
				useAllDomains: true,
			});
		} catch (error) {
			console.error("ensureMailboxDomainRouting", error);
			return NextResponse.json(
				{ error: "Failed to configure inbound routing for all domains. Please try saving again." },
				{ status: 502 },
			);
		}
	}
	if (Object.keys(updateValues).length > 0) {
		await db
			.update(mailboxes)
			.set(updateValues)
			.where(eq(mailboxes.id, id));
	}

	const [mailbox] = await selectMailboxById(db, id);
	const { avatarKey, ownerName, ownerEmail, ownerAvatarKey, ...mailboxDetails } = mailbox!;
	const identity = tracksAccountIdentity(mailbox!, ownerEmail);

	return NextResponse.json({
		mailbox: {
			...mailboxDetails,
			displayName: identity ? ownerName : mailbox!.displayName,
			hasAvatar: identity ? !!ownerAvatarKey : !!avatarKey,
			permission: access.permission,
			canManageSharing: user.role === "admin" && mailbox!.type === "shared" && mailbox!.userId === user.id,
			isPrimary: isPrimaryMailbox(mailbox!, ownerEmail),
			isProtected: (await getProtectedMailboxId(db)) === mailbox!.id,
		},
	});
}

async function deleteHandler(request: Request, { params }: MailboxRouteParams) {
	const { id } = await params;
	const env = getEnv();
	const user = await requireUser(env, request);
	if (!hasValidSessionMutationOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
	const db = getDb(env);
	const [mailbox] = await db.select().from(mailboxes).where(eq(mailboxes.id, id)).limit(1);
	if (!mailbox) return NextResponse.json({ error: "Mailbox not found" }, { status: 404 });

	let allowed = mailbox.userId === user.id && user.canManageMailboxes;
	if (!allowed && user.role === "admin") {
		const [owner] = await db.select({ createdByUserId: users.createdByUserId, role: users.role, isPrimaryAdmin: users.isPrimaryAdmin }).from(users).where(eq(users.id, mailbox.userId)).limit(1);
		allowed = mailbox.userId === user.id || (!!owner && owner.createdByUserId === user.id && canManageUserAccount(user, owner));
	}
	if (!allowed) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
	if ((await getProtectedMailboxId(db)) === mailbox.id) return NextResponse.json({ error: PRIMARY_MAILBOX_DELETE_ERROR }, { status: 409 });

	try {
		await removeMailboxDomainRouting(env, db, {
			id: mailbox.id,
			domainId: mailbox.domainId,
			localPart: mailbox.localPart,
			useAllDomains: mailbox.useAllDomains,
		});
	} catch (err) {
		const message = err instanceof Error ? err.message : "Failed to remove Cloudflare routing rule";
		return NextResponse.json({ error: message }, { status: 502 });
	}

	await db.delete(mailboxes).where(eq(mailboxes.id, id));
	return NextResponse.json({ ok: true });
}

export const GET = appGate("app-email", getHandler);
export const PATCH = appGate("app-email", patchHandler);
export const DELETE = appGate("app-email", deleteHandler);
