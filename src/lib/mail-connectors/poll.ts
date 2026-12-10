import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { domains } from "@/db/schema";
import { mailConnectors } from "@/plugins/generated-mail";
import { createMailHost } from "./host";

/**
 * Runs the `poll` of every connector that has a domain receiving through it (IMAP, which has no webhook).
 * One connector failing does not stop the others; each one's own cursor decides what it fetches next.
 */
export async function runMailPolling(env: CloudflareEnv): Promise<void> {
	for (const connector of mailConnectors) {
		if (!connector.poll) continue;
		const [row] = await getDb(env).select({ id: domains.id }).from(domains).where(eq(domains.receivingProvider, connector.provider as "imap")).limit(1);
		if (!row) continue;
		try {
			await connector.poll(createMailHost(env, connector));
		} catch (error) {
			console.warn(`Polling ${connector.name} failed`, error);
		}
	}
}
