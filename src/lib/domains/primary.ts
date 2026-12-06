import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { primaryDomain } from "@/db/schema";
import { isMissingTableError } from "@/lib/database-errors";

const ROW_ID = "default";

/** The domain chosen as primary, or null when none was chosen (or the migration is not applied yet). */
export async function getStoredPrimaryDomainId(env: CloudflareEnv): Promise<string | null> {
	try {
		const [row] = await getDb(env).select({ domainId: primaryDomain.domainId }).from(primaryDomain).where(eq(primaryDomain.id, ROW_ID)).limit(1);
		return row?.domainId ?? null;
	} catch (error) {
		if (isMissingTableError(error)) return null;
		throw error;
	}
}

export async function setPrimaryDomain(env: CloudflareEnv, domainId: string): Promise<void> {
	const updatedAt = new Date();
	await getDb(env)
		.insert(primaryDomain)
		.values({ id: ROW_ID, domainId, updatedAt })
		.onConflictDoUpdate({ target: primaryDomain.id, set: { domainId, updatedAt } });
}
