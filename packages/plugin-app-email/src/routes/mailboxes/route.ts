import { isDomainPendingDeletion } from "@mailflare/plugin-sdk/host/lib/domains/deletion";
import { NextResponse } from "next/server";
import { isReportAddressReserved } from "@mailflare/plugin-sdk/host/lib/deliverability/report-address";
import { and, eq } from "drizzle-orm";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { domains, mailboxAliases, mailboxes, users } from "@mailflare/plugin-sdk/host/db/schema";
import { requireUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { canManageUserAccount } from "@mailflare/plugin-sdk/host/lib/auth/admin";
import { newId } from "@mailflare/plugin-sdk/host/lib/ids";
import { getLicenseEntitlements } from "@mailflare/plugin-sdk/host/lib/licenses/service";
import { mailboxSchema } from "@mailflare/plugin-sdk/host/lib/validators";
import { ensureMailboxDomainRouting, getMailboxDomainAddresses } from "@mailflare/plugin-sdk/host/lib/mailboxes/domain-addresses";
import { normalizeRecipientLocalPart } from "@mailflare/plugin-sdk/host/lib/email/recipient-address";
import { ensurePersonalMailbox } from "./utils";
import { tracksAccountIdentity } from "@mailflare/plugin-sdk/host/lib/profile/identity-utils";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

async function getHandler(request: Request) {
	const env = getEnv();
	const user = await requireUser(env, request);
	const db = getDb(env);
	const rows = await ensurePersonalMailbox(env, db, user);
	const view = new URL(request.url).searchParams.get("view");
	const options = rows.map((mailbox) => ({
		...mailbox,
		...(mailbox.userId === user.id && tracksAccountIdentity(mailbox, user.email)
			? { displayName: user.name, hasAvatar: !!user.avatarKey }
			: {}),
	}));
	if (view === "selection") return NextResponse.json({ mailboxes: options });

	const senderOptions = Promise.all(rows.map(async (mailbox) => ({
		id: mailbox.id,
		senderAddresses: await getMailboxDomainAddresses(db, mailbox),
	})));
	if (view === "senders") return NextResponse.json({ mailboxes: await senderOptions });

	const [entitlements, senders] = await Promise.all([getLicenseEntitlements(env), senderOptions]);
	return NextResponse.json({
		mailboxes: options.map((mailbox, index) => ({ ...mailbox, senderAddresses: senders[index].senderAddresses })),
		canCreateShared: user.role === "admin" && entitlements.canShareMailboxes,
	});
}

async function postHandler(request: Request) {
	const env = getEnv();
	const user = await requireUser(env, request);
	const parsed = mailboxSchema.safeParse(await request.json());
	if (!parsed.success) {
		return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
	}

	const db = getDb(env);
	const mailboxType = parsed.data.type ?? "personal";
	if (mailboxType === "shared") {
		const entitlements = await getLicenseEntitlements(env);
		if (user.role !== "admin" || !entitlements.canShareMailboxes) {
			return NextResponse.json({ error: "A Team license is required to create shared inboxes" }, { status: 403 });
		}
	}
	const ownerUserId = mailboxType === "shared" ? user.id : parsed.data.ownerUserId ?? user.id;
	if (ownerUserId !== user.id) {
		if (user.role !== "admin") {
			return NextResponse.json({ error: "Forbidden" }, { status: 403 });
		}
		const [owner] = await db
			.select({ id: users.id, role: users.role, isPrimaryAdmin: users.isPrimaryAdmin })
			.from(users)
			.where(and(eq(users.id, ownerUserId), eq(users.createdByUserId, user.id)))
			.limit(1);
		if (!owner || !canManageUserAccount(user, owner)) return NextResponse.json({ error: "Account not found" }, { status: 404 });
	}
	const [domain] = await db
		.select()
		.from(domains)
		.where(eq(domains.id, parsed.data.domainId))
		.limit(1);
	const canUseDomain = domain && (
		domain.userId === user.id ||
		(user.canManageMailboxes && !!user.createdByUserId && domain.userId === user.createdByUserId)
	);
	if (!canUseDomain) {
		return NextResponse.json({ error: "Domain not found" }, { status: 404 });
	}

	const localPart = parsed.data.localPart.toLowerCase();
	if (await isReportAddressReserved(env, domain.id, localPart)) return NextResponse.json({ error: "This address is reserved for DMARC reports" }, { status: 409 });
	// Inbound routing resolves normalized local parts, so a mailbox that only
	// differs by dots or a +tag would shadow the existing address either way.
	const [domainMailboxes, domainAliases] = await Promise.all([
		db.select({ localPart: mailboxes.localPart }).from(mailboxes).where(eq(mailboxes.domainId, domain.id)),
		db.select({ localPart: mailboxAliases.localPart }).from(mailboxAliases).where(eq(mailboxAliases.domainId, domain.id)),
	]);
	const normalized = normalizeRecipientLocalPart(localPart);
	if (domainMailboxes.some((row) => normalizeRecipientLocalPart(row.localPart) === normalized)) {
		return NextResponse.json({ error: "Mailbox already exists" }, { status: 409 });
	}
	if (domainAliases.some((row) => normalizeRecipientLocalPart(row.localPart) === normalized)) {
		return NextResponse.json({ error: "An alias already uses this address" }, { status: 409 });
	}

	if (await isDomainPendingDeletion(env, domain.id)) {
		return NextResponse.json({ error: "This domain is scheduled for removal" }, { status: 409 });
	}

	const id = newId("mbx");
	await db.insert(mailboxes).values({
		id,
		userId: ownerUserId,
		domainId: parsed.data.domainId,
		localPart,
		displayName: parsed.data.displayName,
		type: mailboxType,
	});
	try {
		await ensureMailboxDomainRouting(env, db, { id, domainId: domain.id, localPart, useAllDomains: true });
	} catch (err) {
		await db.delete(mailboxes).where(eq(mailboxes.id, id));
		const message = err instanceof Error ? err.message : "Failed to create Cloudflare routing rule";
		return NextResponse.json({ error: message }, { status: 502 });
	}

	const address = `${localPart}@${domain.hostname}`;

	// The primary mailbox shows the account's name, so a name given for it belongs to the account.
	const displayName = parsed.data.displayName?.trim();
	if (displayName && ownerUserId === user.id && address === user.email) {
		await db.update(users).set({ name: displayName }).where(eq(users.id, user.id));
	}

	return NextResponse.json({
		id,
		address,
		type: mailboxType,
	});
}

export const GET = appGate("app-email", getHandler);
export const POST = appGate("app-email", postHandler);
