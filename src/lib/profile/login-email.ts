import { and, eq, inArray } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { domains, mailboxAliases, mailboxes, users } from "@/db/schema";
import { ensureEmailRoutingRuleToWorker } from "@/lib/cloudflare-api";
import { isReportAddressReserved } from "@/lib/deliverability/report-address";
import { normalizeRecipientLocalPart } from "@/lib/email/recipient-address";
import { canDomainSend } from "@/lib/email/system-mail";
import { newId } from "@/lib/ids";
import { findAllDomainsMailboxFor } from "@/lib/mailboxes/domain-addresses";
import type { SessionUser } from "@/lib/auth/types";
import { mailboxAddress } from "./identity-utils";
import { syncPersonalIdentity } from "./sync";
import type { LoginEmailChange, LoginEmailLookup } from "./login-email-types";

const NOTHING: LoginEmailLookup = { change: null, blocked: null };

/**
 * The login email the user would move to on `hostname`: the same local part there. When one of their own
 * personal mailboxes already has that address only the login email changes. Otherwise the login mailbox is
 * renamed to it, keeping the old address as an alias.
 */
export async function findLoginEmailChange(
	env: CloudflareEnv,
	db: AppDatabase,
	user: SessionUser,
	hostname: string,
): Promise<LoginEmailLookup> {
	const current = user.email.toLowerCase();
	const [localPart, currentHost] = current.split("@");
	const next = `${localPart}@${hostname.toLowerCase()}`;
	if (!localPart || !currentHost || next === current) return NOTHING;

	const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.email, next)).limit(1);
	if (taken) return { change: null, blocked: "taken" };

	const owned = await db
		.select({ mailbox: mailboxes, hostname: domains.hostname, domainOwnerId: domains.userId })
		.from(mailboxes)
		.innerJoin(domains, eq(mailboxes.domainId, domains.id))
		.where(and(eq(mailboxes.userId, user.id), eq(mailboxes.type, "personal"), eq(mailboxes.disabled, false)));

	if (owned.some((row) => mailboxAddress({ localPart: row.mailbox.localPart, hostname: row.hostname }) === next)) {
		return { change: { current, next, rename: null }, blocked: null };
	}

	const identity = owned.find((row) => mailboxAddress({ localPart: row.mailbox.localPart, hostname: row.hostname }) === current);
	if (!identity) return { change: null, blocked: "no_mailbox" };

	const [target] = await db
		.select()
		.from(domains)
		// Same owner, so the old address stays valid as an alias of this mailbox.
		.where(and(eq(domains.hostname, hostname.toLowerCase()), eq(domains.userId, identity.domainOwnerId)))
		.limit(1);
	const receives = !!target
		&& target.receivingProvider !== "none"
		&& (target.receivingProvider !== "cloudflare" || target.routingEnabled || target.zoneId === "manual");
	if (!target || target.status !== "active" || !receives
		|| !canDomainSend(env, { provider: target.sendingProvider, cloudflareSending: target.sendingEnabled, zoneId: target.zoneId })) {
		return { change: null, blocked: "not_ready" };
	}

	const mailbox = identity.mailbox;
	const normalized = normalizeRecipientLocalPart(mailbox.localPart);
	const sameAddress = (row: { localPart: string }) => normalizeRecipientLocalPart(row.localPart) === normalized;
	const [domainMailboxes, domainAliases] = await Promise.all([
		db.select({ localPart: mailboxes.localPart }).from(mailboxes).where(eq(mailboxes.domainId, target.id)),
		db.select({ id: mailboxAliases.id, mailboxId: mailboxAliases.mailboxId, localPart: mailboxAliases.localPart })
			.from(mailboxAliases)
			.where(eq(mailboxAliases.domainId, target.id)),
	]);
	const matchingAliases = domainAliases.filter(sameAddress);
	if (domainMailboxes.some(sameAddress)
		|| matchingAliases.some((alias) => alias.mailboxId !== mailbox.id)
		|| await findAllDomainsMailboxFor(db, mailbox.id, next)
		|| await isReportAddressReserved(env, target.id, mailbox.localPart)) {
		return { change: null, blocked: "taken" };
	}

	return {
		change: {
			current,
			next,
			rename: {
				mailbox,
				domainId: target.id,
				zoneId: target.zoneId,
				receivingProvider: target.receivingProvider,
				replacedAliasIds: matchingAliases.map((alias) => alias.id),
			},
		},
		blocked: null,
	};
}

export async function applyLoginEmailChange(
	env: CloudflareEnv,
	db: AppDatabase,
	user: SessionUser,
	change: LoginEmailChange,
): Promise<void> {
	const updateUser = db.update(users).set({ email: change.next }).where(eq(users.id, user.id));
	if (!change.rename) {
		await updateUser;
		return;
	}

	const { mailbox, domainId, zoneId, receivingProvider, replacedAliasIds } = change.rename;
	// Before any write: the new address must be delivering before the account points at it.
	if (receivingProvider === "cloudflare") await ensureEmailRoutingRuleToWorker(env, zoneId, change.next);

	await db.batch([
		updateUser,
		db.update(mailboxes).set({ domainId }).where(eq(mailboxes.id, mailbox.id)),
		db
			.insert(mailboxAliases)
			.values({ id: newId("als"), mailboxId: mailbox.id, domainId: mailbox.domainId, localPart: mailbox.localPart })
			.onConflictDoNothing(),
		// The new address is the mailbox's own now, so an alias for it would be a duplicate.
		db.delete(mailboxAliases).where(inArray(mailboxAliases.id, replacedAliasIds)),
	]);

	try {
		const [account] = await db.select({ name: users.name, avatarKey: users.avatarKey }).from(users).where(eq(users.id, user.id)).limit(1);
		if (account) await syncPersonalIdentity(db, { userId: user.id, name: account.name, avatarKey: account.avatarKey });
	} catch (error) {
		console.warn("Could not refresh the account identity after a login email change", error);
	}
}
