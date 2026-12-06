import { and, eq, ne } from "drizzle-orm";
import { getDb } from "@/db";
import { domains } from "@/db/schema";
import { isManualZone } from "@/lib/domains/provision";
import { preflightDomain } from "@/lib/domains/preflight";
import type { DomainRow } from "@/lib/domains/types";
import { hasCloudflareCredentials } from "@/lib/runtime";

/**
 * A parent or child of a hostname shares its Cloudflare zone, including rows stored on the "manual" zone that a
 * zone id comparison cannot see, so both must belong to the same account.
 */
export async function assertNoRelatedDomain(db: ReturnType<typeof getDb>, userId: string, hostname: string): Promise<void> {
	// Compared here rather than with LIKE: D1 caps a LIKE pattern at 50 bytes, and an installation has few domains.
	const others = await db.select({ hostname: domains.hostname }).from(domains).where(ne(domains.userId, userId));
	if (others.some((other) => other.hostname.endsWith(`.${hostname}`) || hostname.endsWith(`.${other.hostname}`))) {
		throw new Error("A parent domain or subdomain is already registered to another account");
	}
}

/**
 * A domain added with DNS skipped has the "manual" zone, which every Cloudflare
 * call ignores. Choosing Cloudflare sending or receiving later swaps in the real
 * zone so the usual setup can run. Returns the row unchanged when it already has
 * one, or when there are no Cloudflare credentials to look the zone up with.
 */
export async function adoptCloudflareZone(env: CloudflareEnv, domain: DomainRow): Promise<DomainRow> {
	if (!isManualZone(domain.zoneId) || !hasCloudflareCredentials(env)) return domain;
	const { zone } = await preflightDomain(env, domain.hostname);
	const db = getDb(env);
	await assertNoRelatedDomain(db, domain.userId, domain.hostname);
	const [claimed] = await db
		.select({ id: domains.id })
		.from(domains)
		.where(and(eq(domains.zoneId, zone.id), ne(domains.userId, domain.userId)))
		.limit(1);
	if (claimed) throw new Error("Cloudflare zone is already registered to another account");
	await db.update(domains).set({ zoneId: zone.id }).where(eq(domains.id, domain.id));
	return { ...domain, zoneId: zone.id };
}
