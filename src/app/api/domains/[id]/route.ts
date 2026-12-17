import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { domains } from "@/db/schema";
import { getEnv } from "@/lib/cloudflare";
import { requireUser } from "@/lib/auth/cookies";
import { canManageDomains } from "@/lib/auth/admin";
import { dnsSkippedUpdate, getDomainForUser } from "@/lib/domains/service";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { getDomainDnsView, isDomainDnsReady, markDomainDnsReady } from "@/lib/domains/dns-view";
import { scheduleDeletionResponse } from "@/lib/domains/deletion-response";
import type { DomainDeletionBody } from "@/lib/domains/deletion-types";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
	const { id } = await params;
	const env = getEnv();
	const user = await requireUser(env, request);
	const domain = await getDomainForUser(env, user.id, id);
	if (!domain) return NextResponse.json({ error: "Not found" }, { status: 404 });
	return NextResponse.json({ domain });
}

/**
 * Clears the "DNS skipped" warning once the operator has set the records themselves (activating a manual domain).
 * With `verify`, DNS is checked again and the warning is cleared only when it shows the domain's MX.
 */
export async function PATCH(request: Request, { params }: Params) {
	const { id } = await params;
	const env = getEnv();
	const user = await requireUser(env, request);
	if (!canManageDomains(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
	if (!hasValidSessionMutationOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
	const body = (await request.json().catch(() => null)) as { dnsSkipped?: unknown; verify?: unknown; dnsCheckIgnored?: unknown } | null;
	if (typeof body?.dnsCheckIgnored === "boolean" && body.dnsSkipped === undefined) {
		// "Ignore check": only silences the inbox reminder; DNS state itself is untouched.
		const target = await getDomainForUser(env, user.id, id);
		if (!target) return NextResponse.json({ error: "Not found" }, { status: 404 });
		await getDb(env).update(domains).set({ dnsCheckIgnored: body.dnsCheckIgnored }).where(eq(domains.id, id));
		return NextResponse.json({ domain: { ...target, dnsCheckIgnored: body.dnsCheckIgnored } });
	}
	if (typeof body?.dnsSkipped !== "boolean") {
		return NextResponse.json({ error: "dnsSkipped must be a boolean" }, { status: 400 });
	}
	const domain = await getDomainForUser(env, user.id, id);
	if (!domain) return NextResponse.json({ error: "Not found" }, { status: 404 });
	if (body.verify === true) {
		// Refresh the records the Domains page shows too; a failure there does not decide the warning.
		await getDomainDnsView(env, domain).catch((error) => console.warn("Failed to recheck DNS records", error));
		if ((await isDomainDnsReady(env, domain)) !== true) return NextResponse.json({ domain, verified: false });
	} else if (!body.dnsSkipped) {
		await markDomainDnsReady(env, domain);
	}
	const update = dnsSkippedUpdate(domain, body.dnsSkipped);
	await getDb(env).update(domains).set(update).where(eq(domains.id, id));
	return NextResponse.json({ domain: { ...domain, ...update } });
}

export async function DELETE(request: Request, { params }: Params) {
	const { id } = await params;
	const env = getEnv();
	const user = await requireUser(env, request);
	if (!canManageDomains(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
	if (!hasValidSessionMutationOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
	const domain = await getDomainForUser(env, user.id, id);
	if (!domain) return NextResponse.json({ error: "Not found" }, { status: 404 });
	// Schedules the removal. `mailboxes` says what happens to each mailbox on the domain; `{ force: true,
	// confirm: "<host name>" }` skips the MTA-STS checks.
	const body = (await request.json().catch(() => null)) as DomainDeletionBody | null;
	return scheduleDeletionResponse(env, domain, body, user.id);
}
