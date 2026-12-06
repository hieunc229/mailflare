import { and, eq, inArray, isNotNull, isNull, lte, ne, or } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db";
import { domainDeletions, domains, mailboxAliases, mailboxes, messageAttachments, messages, users } from "@/db/schema";
import { bumpSecurityVersion } from "@/lib/auth/webauthn/grants";
import { ensureEmailRoutingRuleToWorker } from "@/lib/cloudflare-api";
import { isMissingTableError } from "@/lib/database-errors";
import { isReportAddressReserved } from "@/lib/deliverability/report-address";
import { assertDomainRemovable, assertDomainSchedulable } from "@/lib/deliverability/mta-sts-guard";
import { deleteUnreferencedObjects } from "@/lib/drive/shared-objects";
import { normalizeRecipientLocalPart } from "@/lib/email/recipient-address";
import { createAuditLog } from "@/lib/mailboxes/audit";
import { removeMailboxDomainRouting } from "@/lib/mailboxes/domain-addresses";
import { getProtectedMailboxId } from "@/lib/mailboxes/primary-mailbox";
import { mailboxAddress } from "@/lib/profile/identity-utils";
import { syncPersonalIdentity } from "@/lib/profile/sync";
import { removeDomainForUser } from "./service";
import { getDomainDeletionDate, parseDeletionPlan } from "./deletion-utils";
import type { DomainDeletionPlan, DomainDeletionPreview, PendingDomainDeletion } from "./deletion-types";
import type { DomainRow } from "./types";

export class DomainDeletionError extends Error {
	constructor(message: string, readonly status: 400 | 409 = 409, readonly code?: "MAILBOX_CHOICES_REQUIRED") {
		super(message);
		this.name = "DomainDeletionError";
	}
}

const MIGRATION_NEEDED = "Apply the pending database migration in Admin settings first";
/** D1 allows 100 bound parameters per statement. */
const MESSAGE_BATCH = 90;
/** Bounds one run; a large mailbox drains over several. */
const BATCHES_PER_RUN = 5;

/** Scheduled removals by domain id. Empty before the migration. */
export async function listPendingDeletions(env: CloudflareEnv): Promise<Map<string, PendingDomainDeletion>> {
	try {
		const rows = await getDb(env).select().from(domainDeletions);
		return new Map(rows.map((row) => [row.domainId, { deleteAfter: row.deleteAfter.toISOString(), started: !!row.startedAt, error: row.error }]));
	} catch (error) {
		if (isMissingTableError(error)) return new Map();
		throw error;
	}
}

export async function isDomainPendingDeletion(env: CloudflareEnv, domainId: string): Promise<boolean> {
	return (await listPendingDeletions(env)).has(domainId);
}

/** The mailboxes a removal has to decide about, and where each one can go. */
export async function getDomainDeletionPreview(env: CloudflareEnv, domain: DomainRow): Promise<DomainDeletionPreview> {
	const db = getDb(env);
	const pending = await listPendingDeletions(env);
	const [affected, siblings, protectedId, incomingAliases] = await Promise.all([
		db
			.select({ id: mailboxes.id, localPart: mailboxes.localPart, ownerEmail: users.email })
			.from(mailboxes)
			.innerJoin(users, eq(mailboxes.userId, users.id))
			.where(eq(mailboxes.domainId, domain.id)),
		db
			.select()
			.from(domains)
			.where(and(eq(domains.userId, domain.userId), eq(domains.status, "active"), ne(domains.id, domain.id))),
		getProtectedMailboxId(db),
		db
			.select({ localPart: mailboxAliases.localPart, mailboxDomainId: mailboxes.domainId })
			.from(mailboxAliases)
			.innerJoin(mailboxes, eq(mailboxAliases.mailboxId, mailboxes.id))
			.where(eq(mailboxAliases.domainId, domain.id)),
	]);

	const candidates = await Promise.all(
		siblings
			.filter((target) => !pending.has(target.id) && target.receivingProvider !== "none")
			.map(async (target) => {
				const [direct, aliases] = await Promise.all([
					db.select({ localPart: mailboxes.localPart }).from(mailboxes).where(eq(mailboxes.domainId, target.id)),
					db.select({ localPart: mailboxAliases.localPart, mailboxId: mailboxAliases.mailboxId }).from(mailboxAliases).where(eq(mailboxAliases.domainId, target.id)),
				]);
				return { target, direct, aliases };
			}),
	);

	const result: DomainDeletionPreview["mailboxes"] = [];
	for (const mailbox of affected) {
		const normalized = normalizeRecipientLocalPart(mailbox.localPart);
		const targets: { id: string; hostname: string }[] = [];
		for (const { target, direct, aliases } of candidates) {
			const taken = direct.some((row) => normalizeRecipientLocalPart(row.localPart) === normalized)
				// The mailbox's own alias there is simply replaced by the move.
				|| aliases.some((row) => row.mailboxId !== mailbox.id && normalizeRecipientLocalPart(row.localPart) === normalized)
				|| await isReportAddressReserved(env, target.id, mailbox.localPart);
			if (!taken) targets.push({ id: target.id, hostname: target.hostname });
		}
		const address = mailboxAddress({ localPart: mailbox.localPart, hostname: domain.hostname });
		result.push({
			id: mailbox.id,
			address,
			isPrimaryMailbox: mailbox.id === protectedId,
			isLoginAddress: mailbox.ownerEmail.toLowerCase() === address,
			targets,
		});
	}
	return {
		mailboxes: result,
		removedAliases: incomingAliases
			.filter((alias) => alias.mailboxDomainId !== domain.id)
			.map((alias) => mailboxAddress({ localPart: alias.localPart, hostname: domain.hostname })),
	};
}

/** Why the plan cannot be carried out as things stand, or null. */
async function findPlanProblem(env: CloudflareEnv, domain: DomainRow, plan: DomainDeletionPlan): Promise<DomainDeletionError | null> {
	const preview = await getDomainDeletionPreview(env, domain);
	const loginTargets = new Set<string>();
	for (const mailbox of preview.mailboxes) {
		const choice = plan.mailboxes[mailbox.id];
		if (!choice) return new DomainDeletionError(`Choose what happens to ${mailbox.address}`, 409, "MAILBOX_CHOICES_REQUIRED");
		if (choice.action === "delete") {
			if (mailbox.isPrimaryMailbox) return new DomainDeletionError(`${mailbox.address} is the primary mailbox: move it to another domain`);
			continue;
		}
		const target = mailbox.targets.find((item) => item.id === choice.domainId);
		if (!target) return new DomainDeletionError(`${mailbox.address} cannot move to the chosen domain`);
		if (!mailbox.isLoginAddress) continue;
		const next = `${mailbox.address.split("@")[0]}@${target.hostname}`;
		const [taken] = await getDb(env).select({ id: users.id }).from(users).where(eq(users.email, next)).limit(1);
		if (taken || loginTargets.has(next)) return new DomainDeletionError(`${next} is already another account's login email`);
		loginTargets.add(next);
	}
	return null;
}

/** Records the removal. Nothing changes until the delay has passed. */
export async function scheduleDomainDeletion(
	env: CloudflareEnv,
	domain: DomainRow,
	plan: DomainDeletionPlan,
	actorUserId: string,
	now = new Date(),
): Promise<Date> {
	if (!plan.force) await assertDomainSchedulable(env, domain);
	const problem = await findPlanProblem(env, domain, plan);
	if (problem) throw problem;
	const deleteAfter = getDomainDeletionDate(now);
	try {
		// A second request must not push the date back or rewrite a removal in progress.
		const inserted = await getDb(env)
			.insert(domainDeletions)
			.values({ domainId: domain.id, plan: JSON.stringify(plan), deleteAfter })
			.onConflictDoNothing()
			.returning({ domainId: domainDeletions.domainId });
		if (inserted.length === 0) throw new DomainDeletionError("This domain is already scheduled for removal");
	} catch (error) {
		if (isMissingTableError(error)) throw new DomainDeletionError(MIGRATION_NEEDED);
		throw error;
	}
	await createAuditLog(env, { actorUserId, action: "domain.delete_scheduled", metadata: { hostname: domain.hostname, deleteAfter: deleteAfter.toISOString(), plan } });
	return deleteAfter;
}

export async function cancelDomainDeletion(env: CloudflareEnv, domain: DomainRow, actorUserId: string): Promise<void> {
	try {
		const removed = await getDb(env)
			.delete(domainDeletions)
			// A removal that is stuck on a problem can be called off too, keeping what is left.
			.where(and(eq(domainDeletions.domainId, domain.id), or(isNull(domainDeletions.startedAt), isNotNull(domainDeletions.error))))
			.returning({ domainId: domainDeletions.domainId });
		if (removed.length === 0) throw new DomainDeletionError("This removal is running or was never scheduled");
	} catch (error) {
		if (isMissingTableError(error)) throw new DomainDeletionError(MIGRATION_NEEDED);
		throw error;
	}
	await createAuditLog(env, { actorUserId, action: "domain.delete_cancelled", metadata: { hostname: domain.hostname } });
}

async function moveMailbox(env: CloudflareEnv, db: AppDatabase, mailbox: typeof mailboxes.$inferSelect, from: DomainRow, targetId: string) {
	const [target] = await db.select().from(domains).where(eq(domains.id, targetId)).limit(1);
	if (!target) throw new DomainDeletionError("The domain to move a mailbox to no longer exists");
	const previous = mailboxAddress({ localPart: mailbox.localPart, hostname: from.hostname });
	const next = mailboxAddress({ localPart: mailbox.localPart, hostname: target.hostname });
	// Before any write: the new address must be delivering before the mailbox points at it.
	if (target.receivingProvider === "cloudflare") await ensureEmailRoutingRuleToWorker(env, target.zoneId, next);
	const [owner] = await db.select().from(users).where(eq(users.id, mailbox.userId)).limit(1);
	const followsLogin = owner?.email.toLowerCase() === previous;
	const sameLocalPart = normalizeRecipientLocalPart(mailbox.localPart);
	const ownAliases = (await db
		.select({ id: mailboxAliases.id, localPart: mailboxAliases.localPart })
		.from(mailboxAliases)
		.where(and(eq(mailboxAliases.mailboxId, mailbox.id), eq(mailboxAliases.domainId, target.id))))
		.filter((alias) => normalizeRecipientLocalPart(alias.localPart) === sameLocalPart);

	await db.batch([
		db.update(mailboxes).set({ domainId: target.id }).where(eq(mailboxes.id, mailbox.id)),
		db.delete(mailboxAliases).where(inArray(mailboxAliases.id, ownAliases.map((alias) => alias.id))),
		...(followsLogin ? [db.update(users).set({ email: next }).where(eq(users.id, mailbox.userId))] : []),
	]);
	if (followsLogin && owner) {
		await bumpSecurityVersion(db, owner.id);
		await syncPersonalIdentity(db, { userId: owner.id, name: owner.name, avatarKey: owner.avatarKey })
			.catch((error) => console.warn("Could not refresh the account identity after a mailbox move", error));
	}
}

/** Deletes a slice of the mailbox's mail. True once none is left. */
async function drainMailbox(env: CloudflareEnv, db: AppDatabase, mailboxId: string, budget: { batches: number }): Promise<boolean> {
	while (budget.batches > 0) {
		const rows = await db.select({ id: messages.id, rawR2Key: messages.rawR2Key }).from(messages).where(eq(messages.mailboxId, mailboxId)).limit(MESSAGE_BATCH);
		if (rows.length === 0) return true;
		budget.batches -= 1;
		const ids = rows.map((row) => row.id);
		const attachments = await db.select({ id: messageAttachments.id, key: messageAttachments.r2Key }).from(messageAttachments).where(inArray(messageAttachments.messageId, ids));
		// A Drive item saved from an attachment keeps the object alive.
		await deleteUnreferencedObjects(env, db, attachments.map((row) => row.key), { attachmentIds: attachments.map((row) => row.id) });
		const rawKeys = rows.map((row) => row.rawR2Key).filter((key): key is string => !!key);
		if (rawKeys.length > 0) await env.BUCKET.delete(rawKeys);
		await db.delete(messages).where(inArray(messages.id, ids));
	}
	return false;
}

async function runDomainDeletion(env: CloudflareEnv, row: typeof domainDeletions.$inferSelect, now: Date, budget: { batches: number }) {
	const db = getDb(env);
	const [domain] = await db.select().from(domains).where(eq(domains.id, row.domainId)).limit(1);
	if (!domain) return;
	const plan = parseDeletionPlan(row.plan);
	// Checked again every run: mailboxes, targets and the primary admin may have changed since.
	const problem = await findPlanProblem(env, domain, plan);
	if (problem) throw problem;
	if (!plan.force) await assertDomainRemovable(env, domain);
	if (!row.startedAt) {
		// Claims the removal, so a cancel that arrived meanwhile wins.
		const claimed = await db.update(domainDeletions).set({ startedAt: now })
			.where(and(eq(domainDeletions.domainId, domain.id), isNull(domainDeletions.startedAt)))
			.returning({ domainId: domainDeletions.domainId });
		if (claimed.length === 0) return;
	}

	const affected = await db.select().from(mailboxes).where(eq(mailboxes.domainId, domain.id));
	// Moves first, so the mail people keep is safe before anything is deleted.
	affected.sort((a, b) => Number(plan.mailboxes[a.id]?.action === "delete") - Number(plan.mailboxes[b.id]?.action === "delete"));
	for (const mailbox of affected) {
		const choice = plan.mailboxes[mailbox.id]!;
		if (choice.action === "move") {
			await moveMailbox(env, db, mailbox, domain, choice.domainId);
			continue;
		}
		if (!(await drainMailbox(env, db, mailbox.id, budget))) return;
		await removeMailboxDomainRouting(env, db, mailbox);
		await db.delete(mailboxes).where(eq(mailboxes.id, mailbox.id));
	}
	await removeDomainForUser(env, domain.userId, domain.id, plan.force ? { confirm: domain.hostname } : undefined);
}

/** Carries out the removals whose delay has passed. Runs from the frequent scheduled jobs. */
export async function runDomainDeletions(env: CloudflareEnv, now = new Date()): Promise<void> {
	const db = getDb(env);
	let due: (typeof domainDeletions.$inferSelect)[];
	try {
		due = await db.select().from(domainDeletions).where(lte(domainDeletions.deleteAfter, now)).limit(20);
	} catch (error) {
		if (isMissingTableError(error)) return;
		throw error;
	}
	const budget = { batches: BATCHES_PER_RUN };
	for (const row of due) {
		try {
			await runDomainDeletion(env, row, now, budget);
			if (row.error) await db.update(domainDeletions).set({ error: null }).where(eq(domainDeletions.domainId, row.domainId));
		} catch (error) {
			console.error("Domain removal failed", { domainId: row.domainId, error });
			const message = error instanceof Error ? error.message : "Domain removal failed";
			await db.update(domainDeletions).set({ error: message.slice(0, 500) }).where(eq(domainDeletions.domainId, row.domainId));
		}
	}
}
