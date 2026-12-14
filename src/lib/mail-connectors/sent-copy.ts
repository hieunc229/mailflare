import { eq } from "drizzle-orm";
import type { OutboundProviderMessage } from "@mailflare/plugin-sdk/mail";
import { getDb } from "@/db";
import { domains } from "@/db/schema";
import { getEmailAddress } from "@/lib/email/address";
import { findMailConnector } from "./registry";
import { createMailHost } from "./host";

/**
 * Gives the connector that receives the From domain's mail (IMAP) a copy of what was sent, whichever provider sent it.
 * The message is already out, so a failure is logged and never fails the send.
 */
export async function saveSentCopy(env: CloudflareEnv, message: OutboundProviderMessage, messageId: string): Promise<void> {
	try {
		const hostname = getEmailAddress(message.from).split("@")[1]?.toLowerCase();
		if (!hostname) return;
		const [domain] = await getDb(env).select({ provider: domains.receivingProvider }).from(domains).where(eq(domains.hostname, hostname)).limit(1);
		if (!domain || domain.provider === "none") return;
		const connector = findMailConnector(domain.provider);
		if (connector?.saveSent) await connector.saveSent(createMailHost(env, connector), message, messageId);
	} catch (error) {
		console.error("Saving the sent copy failed", error);
	}
}
