import { NextRequest, NextResponse } from "next/server";
import { unknownProviderMessage } from "@/lib/mail-connectors/providers";
import { getEnv } from "@/lib/cloudflare";
import { requireUser } from "@/lib/auth/cookies";
import { canManageDomains, isPrimaryAdmin } from "@/lib/auth/admin";
import { getStoredPrimaryDomainId } from "@/lib/domains/primary";
import { listPendingDeletions } from "@/lib/domains/deletion";
import { orderByPrimary } from "@/lib/domains/primary-utils";
import { addDomainSchema } from "@/lib/validators";
import { addDomainForUser, listUserDomains } from "@/lib/domains/service";
import { domainListOwnerIds } from "@/lib/domains/utils";
import type { DnsStatusSummary } from "@/lib/dns-status";
import { isDomainDnsReady, summariseDomainDns } from "@/lib/domains/dns-view";
import { getDomainProvisioningError } from "@/lib/domains/errors";
import { mtaStsBlockedResponse } from "@/lib/deliverability/mta-sts-block-response";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { getDomainPlatform } from "@/lib/domains/platform";

export async function GET(request: NextRequest) {
	const env = getEnv();
	const user = await requireUser(env, request);
	const storedPrimaryId = await getStoredPrimaryDomainId(env);
	// Only the primary admin's own list can tell which domain is primary when none was chosen yet.
	const domains = orderByPrimary(await listUserDomains(env, domainListOwnerIds(user)), storedPrimaryId, isPrimaryAdmin(user));

	const includeDns = request.nextUrl.searchParams.get("includeDns") === "true";

	const dns: Record<string, DnsStatusSummary> = {};
	let domainViews = domains;
	if (includeDns) {
		const results = await Promise.allSettled(
			domains.map(async (domain) => {
				const { summary, sendingEnabled } = await summariseDomainDns(env, domain, { saved: true });
				return { id: domain.id, summary, sendingEnabled };
			}),
		);
		const sendingEnabledByDomain = new Map<string, boolean>();
		for (const r of results) {
			if (r.status === "fulfilled") {
				dns[r.value.id] = r.value.summary;
				sendingEnabledByDomain.set(r.value.id, r.value.sendingEnabled);
			}
		}
		domainViews = domains.map((domain) => ({
			...domain,
			sendingEnabled: sendingEnabledByDomain.get(domain.id) ?? domain.sendingEnabled,
		}));
	}

	if (request.nextUrl.searchParams.get("dnsStatus") === "true") {
		domainViews = await Promise.all(
			domainViews.map(async (domain) => ({
				...domain,
				// A domain that receives nothing, by choice, has no inbound DNS to miss.
				dnsReady: domain.receivingProvider === "none" && !domain.dnsSkipped
					? true
					: await isDomainDnsReady(env, domain, { saved: true }),
			})),
		);
	}

	const pending = await listPendingDeletions(env);
	// Domains waiting to be removed go to the bottom.
	const listed = domainViews
		.map((domain) => ({ ...domain, pendingDeletion: pending.get(domain.id) ?? null }))
		.sort((a, b) => Number(!!a.pendingDeletion) - Number(!!b.pendingDeletion));

	return NextResponse.json({ domains: listed, dns: includeDns ? dns : undefined, canSetPrimary: isPrimaryAdmin(user), platform: getDomainPlatform(env) });
}

export async function POST(request: Request) {
	const env = getEnv();
	const user = await requireUser(env, request);
	if (!canManageDomains(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
	if (!hasValidSessionMutationOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
	const parsed = addDomainSchema.safeParse(await request.json());
	if (!parsed.success) {
		return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
	}

	const unknown = unknownProviderMessage(parsed.data);
	if (unknown) return NextResponse.json({ error: unknown }, { status: 400 });

	try {
		const result = await addDomainForUser(env, user.id, parsed.data.hostname, {
			enableRouting: parsed.data.enableRouting,
			enableSending: parsed.data.enableSending,
			replaceMxRecords: parsed.data.replaceMxRecords,
			skipDns: parsed.data.skipDns,
			receivingProvider: parsed.data.receivingProvider,
			sendingProvider: parsed.data.sendingProvider,
		});
		return NextResponse.json(result);
	} catch (err) {
		const blocked = await mtaStsBlockedResponse(err);
		if (blocked) return blocked;
		const failure = getDomainProvisioningError(err, "Failed to add domain");
		return NextResponse.json(
			{ error: failure.message, code: failure.code },
			{ status: failure.status },
		);
	}
}
