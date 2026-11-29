import { and, eq } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { domains, mailboxes, users } from "@/db/schema";
import { ensureMailboxDomainRouting, getMailboxDomainAddresses } from "@/lib/mailboxes/domain-addresses";
import type { SessionUser } from "@/lib/auth/types";
import { mailboxAddress } from "./identity-utils";
import type { LoginEmailChange } from "./login-email-types";

/**
 * The login email the user would move to on `hostname`: the same local part there. It must already be an
 * address of one of their own personal mailboxes and not another account's, otherwise null.
 */
export async function findLoginEmailChange(
	db: AppDatabase,
	user: SessionUser,
	hostname: string,
): Promise<LoginEmailChange | null> {
	const current = user.email.toLowerCase();
	const [localPart, currentHost] = current.split("@");
	const next = `${localPart}@${hostname.toLowerCase()}`;
	if (!localPart || !currentHost || next === current) return null;

	const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.email, next)).limit(1);
	if (taken) return null;

	const owned = await db
		.select({ mailbox: mailboxes, hostname: domains.hostname, domainOwnerId: domains.userId, domainStatus: domains.status })
		.from(mailboxes)
		.innerJoin(domains, eq(mailboxes.domainId, domains.id))
		.where(and(eq(mailboxes.userId, user.id), eq(mailboxes.type, "personal"), eq(mailboxes.disabled, false)));

	if (owned.some((row) => mailboxAddress({ localPart: row.mailbox.localPart, hostname: row.hostname }) === next)) {
		return { current, next, rehome: null };
	}

	// The current login mailbox may reach the new address through "use all domains". It then has to move to
	// that domain, so it stays the mailbox that carries the account's name and avatar.
	const identity = owned.find((row) => mailboxAddress({ localPart: row.mailbox.localPart, hostname: row.hostname }) === current);
	if (!identity?.mailbox.useAllDomains || identity.domainStatus !== "active") return null;
	if (!(await getMailboxDomainAddresses(db, identity.mailbox)).includes(next)) return null;
	const [target] = await db
		.select({ id: domains.id })
		.from(domains)
		// Same owner, so the old address stays covered by "use all domains".
		.where(and(eq(domains.hostname, hostname.toLowerCase()), eq(domains.userId, identity.domainOwnerId)))
		.limit(1);
	if (!target) return null;
	return { current, next, rehome: { mailbox: identity.mailbox, domainId: target.id } };
}

export async function applyLoginEmailChange(
	env: CloudflareEnv,
	db: AppDatabase,
	userId: string,
	change: LoginEmailChange,
): Promise<void> {
	if (change.rehome) {
		const { mailbox, domainId } = change.rehome;
		await db.update(mailboxes).set({ domainId }).where(eq(mailboxes.id, mailbox.id));
	}
	await db.update(users).set({ email: change.next }).where(eq(users.id, userId));
	if (change.rehome) {
		const { mailbox, domainId } = change.rehome;
		try {
			await ensureMailboxDomainRouting(env, db, { ...mailbox, domainId });
		} catch (error) {
			// The address set is unchanged, so its routing rules already exist.
			console.warn("Could not refresh mailbox routing after a login email change", error);
		}
	}
}
