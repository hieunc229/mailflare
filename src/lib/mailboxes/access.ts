import { and, eq, inArray } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { domains, mailboxAccess, mailboxes, messages, users } from "@/db/schema";
import { getAccountStatus } from "@/lib/accounts/deletion-utils";
import type { SessionUser } from "@/lib/auth/types";
import { isTeamMailboxSharingEnabled } from "./access-utils";
import type { MailboxAccessLevel, MailboxPermission } from "./types";

const permissionRank: Record<MailboxPermission, number> = {
	read_only: 1,
	send_on_behalf: 2,
	send_as: 3,
	full_access: 4,
};

export function hasMailboxPermission(permission: MailboxPermission, required: MailboxPermission): boolean {
	return permissionRank[permission] >= permissionRank[required];
}

export async function getMailboxAccessLevel(
	db: AppDatabase,
	user: Pick<SessionUser, "id" | "role">,
	mailboxId: string,
): Promise<MailboxAccessLevel | null> {
	const [mailbox] = await db.select().from(mailboxes).where(eq(mailboxes.id, mailboxId)).limit(1);
	return mailbox ? resolveMailboxAccess(db, user, mailbox) : null;
}

/** A message and the user's access to its mailbox, read in one query. Null when there is no access. */
export async function getMessageWithAccess(
	db: AppDatabase,
	user: Pick<SessionUser, "id" | "role">,
	messageId: string,
) {
	const [row] = await db
		.select({ message: messages, mailbox: mailboxes })
		.from(messages)
		.innerJoin(mailboxes, eq(mailboxes.id, messages.mailboxId))
		.where(eq(messages.id, messageId))
		.limit(1);
	if (!row) return null;
	const access = await resolveMailboxAccess(db, user, row.mailbox);
	return access ? { message: row.message, access } : null;
}

async function resolveMailboxAccess(
	db: AppDatabase,
	user: Pick<SessionUser, "id" | "role">,
	mailbox: MailboxAccessLevel["mailbox"],
): Promise<MailboxAccessLevel | null> {
	if (mailbox.disabled) return null;

	const isOwner = mailbox.userId === user.id;
	if (isOwner) return buildAccess(mailbox, "full_access", true);
	if (mailbox.type !== "shared" || !(await isTeamMailboxSharingEnabled(db))) return null;

	const [delegatedAccess] = await db
		.select({ permission: mailboxAccess.permission })
		.from(mailboxAccess)
		.where(and(eq(mailboxAccess.mailboxId, mailbox.id), eq(mailboxAccess.userId, user.id)))
		.limit(1);
	if (delegatedAccess) return buildAccess(mailbox, delegatedAccess.permission, false);

	return null;
}

/** Enabled users who may send for the mailbox: its owner plus, on a shared mailbox, anyone granted send_on_behalf or more. */
export async function listMailboxSenders(db: AppDatabase, mailbox: Pick<MailboxAccessLevel["mailbox"], "id" | "userId" | "type">) {
	const ids = new Set([mailbox.userId]);
	if (mailbox.type === "shared" && (await isTeamMailboxSharingEnabled(db))) {
		const grants = await db
			.select({ userId: mailboxAccess.userId })
			.from(mailboxAccess)
			.where(and(eq(mailboxAccess.mailboxId, mailbox.id), inArray(mailboxAccess.permission, ["send_on_behalf", "send_as", "full_access"])));
		for (const grant of grants) ids.add(grant.userId);
	}
	const all = [...ids];
	const senders: { id: string; name: string; email: string }[] = [];
	// D1 allows at most 100 bound parameters per statement.
	for (let index = 0; index < all.length; index += 90) {
		const rows = await db.select({ id: users.id, name: users.name, email: users.email, disabled: users.disabled }).from(users).where(inArray(users.id, all.slice(index, index + 90)));
		for (const { id, name, email, disabled } of rows) if (!disabled) senders.push({ id, name, email });
	}
	return senders;
}

export async function listAccessibleMailboxes(db: AppDatabase, user: Pick<SessionUser, "id" | "email" | "role">) {
	const ownedQuery = db
		.select({
			id: mailboxes.id,
			userId: mailboxes.userId,
			domainId: mailboxes.domainId,
		localPart: mailboxes.localPart,
		displayName: mailboxes.displayName,
		signature: mailboxes.signature,
		autoReplyEnabled: mailboxes.autoReplyEnabled,
		autoReplySubject: mailboxes.autoReplySubject,
		autoReplyBody: mailboxes.autoReplyBody,
		autoReplyStartAt: mailboxes.autoReplyStartAt,
		autoReplyEndAt: mailboxes.autoReplyEndAt,
		useAllDomains: mailboxes.useAllDomains,
			avatarKey: mailboxes.avatarKey,
			type: mailboxes.type,
			disabled: mailboxes.disabled,
			createdAt: mailboxes.createdAt,
			hostname: domains.hostname,
			ownerLastSignInAt: users.lastSignInAt,
			ownerDisabled: users.disabled,
			ownerDeletedAt: users.deletedAt,
		})
		.from(mailboxes)
		.innerJoin(domains, eq(mailboxes.domainId, domains.id))
		.leftJoin(users, eq(mailboxes.userId, users.id))
		.where(and(eq(mailboxes.userId, user.id), eq(mailboxes.disabled, false)));
	const [ownedRows, sharingEnabled] = await Promise.all([ownedQuery, isTeamMailboxSharingEnabled(db)]);
	const owned = ownedRows
		.map((row) => {
			const { avatarKey, ownerLastSignInAt, ownerDisabled, ownerDeletedAt, ...mailbox } = row;
			return {
				...mailbox,
				hasAvatar: !!avatarKey,
				status: row.type === "shared" ? "active" as const : getAccountStatus({ disabled: !!ownerDisabled, deletedAt: ownerDeletedAt }),
				lastSignInAt: row.type === "shared" ? null : ownerLastSignInAt ?? null,
				permission: "full_access" as MailboxPermission,
				isPrimary: `${row.localPart}@${row.hostname}` === user.email,
			};
		});

	if (!sharingEnabled) return owned;
	const sharedRows = await db
		.select({
			id: mailboxes.id,
			userId: mailboxes.userId,
			domainId: mailboxes.domainId,
		localPart: mailboxes.localPart,
		displayName: mailboxes.displayName,
		signature: mailboxes.signature,
		autoReplyEnabled: mailboxes.autoReplyEnabled,
		autoReplySubject: mailboxes.autoReplySubject,
		autoReplyBody: mailboxes.autoReplyBody,
		autoReplyStartAt: mailboxes.autoReplyStartAt,
		autoReplyEndAt: mailboxes.autoReplyEndAt,
		useAllDomains: mailboxes.useAllDomains,
			avatarKey: mailboxes.avatarKey,
			type: mailboxes.type,
			disabled: mailboxes.disabled,
			createdAt: mailboxes.createdAt,
			hostname: domains.hostname,
			permission: mailboxAccess.permission,
		})
		.from(mailboxAccess)
		.innerJoin(mailboxes, eq(mailboxAccess.mailboxId, mailboxes.id))
		.innerJoin(domains, eq(mailboxes.domainId, domains.id))
		.where(
			and(
				eq(mailboxAccess.userId, user.id),
				eq(mailboxes.type, "shared"),
				eq(mailboxes.disabled, false),
			),
		);
	const shared = sharedRows.map((row) => {
		const { avatarKey, ...mailbox } = row;
		return {
			...mailbox,
			hasAvatar: !!avatarKey,
			status: "active" as const,
			lastSignInAt: null,
			isPrimary: false,
		};
	});

	return [...owned, ...shared];
}

export async function listAccessibleMailboxIds(db: AppDatabase, user: Pick<SessionUser, "id" | "email" | "role">) {
	const rows = await listAccessibleMailboxes(db, user);
	return rows.map((row) => row.id);
}

function buildAccess(
	mailbox: MailboxAccessLevel["mailbox"],
	permission: MailboxPermission,
	isOwner: boolean,
): MailboxAccessLevel {
	return {
		mailbox,
		permission,
		isOwner,
		canRead: hasMailboxPermission(permission, "read_only"),
		canSendAs: hasMailboxPermission(permission, "send_as"),
		canSendOnBehalf: hasMailboxPermission(permission, "send_on_behalf"),
		canManage: hasMailboxPermission(permission, "full_access"),
	};
}
