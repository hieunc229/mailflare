import { and, eq } from "drizzle-orm";
import type { AppDatabase } from "@mailflare/plugin-sdk/host/db";
import { domains, mailboxes } from "@mailflare/plugin-sdk/host/db/schema";
import { ensureEmailRoutingRuleToWorker } from "@mailflare/plugin-sdk/host/lib/cloudflare-api";
import { ensureMailboxDomainRouting } from "@mailflare/plugin-sdk/host/lib/mailboxes/domain-addresses";
import { newId } from "@mailflare/plugin-sdk/host/lib/ids";
import { listAccessibleMailboxes } from "@mailflare/plugin-sdk/host/lib/mailboxes/access";
import { isReportAddressReserved } from "@mailflare/plugin-sdk/host/lib/deliverability/report-address";
import type { SessionUser } from "@mailflare/plugin-sdk/host/lib/auth/types";

export async function ensurePersonalMailbox(env: CloudflareEnv, db: AppDatabase, user: SessionUser) {
	const current = await listAccessibleMailboxes(db, user);
	if (current.some((mailbox) => mailbox.userId === user.id && mailbox.type === "personal")) return current;

	const [localPart, hostname] = user.email.toLowerCase().split("@");
	if (!localPart || !hostname) return current;
	const [domain] = await db.select().from(domains).where(eq(domains.hostname, hostname)).limit(1);
	if (!domain) return current;
	// A domain that receives DMARC reports at this local part has no mailbox there; the address would only swallow them.
	if (await isReportAddressReserved(env, domain.id, localPart)) return current;

	const [existing] = await db
		.select({ id: mailboxes.id })
		.from(mailboxes)
		.where(and(eq(mailboxes.domainId, domain.id), eq(mailboxes.localPart, localPart)))
		.limit(1);
	if (existing) return current;

	try {
		await ensureEmailRoutingRuleToWorker(env, domain.zoneId, user.email);
	} catch {
		// Mailbox visibility should not depend on routing API availability.
	}

	const id = newId("mbx");
	try {
		await db.insert(mailboxes).values({
			id,
			userId: user.id,
			domainId: domain.id,
			localPart,
			displayName: user.name || localPart,
			type: "personal",
		});
	} catch {
		return current;
	}
	try {
		await ensureMailboxDomainRouting(env, db, { id, domainId: domain.id, localPart, useAllDomains: true });
	} catch {
		// Mailbox visibility should not depend on routing API availability.
	}

	return listAccessibleMailboxes(db, user);
}
