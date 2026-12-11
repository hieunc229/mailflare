import { isEmailAppOn } from "@/lib/apps/mail-app";
import { and, asc, eq, ne } from "drizzle-orm";
import { getDb } from "@/db";
import { domains, mailboxes, users } from "@/db/schema";
import { formatEmailAddress } from "@/lib/email/address";
import { getOutboundProviderConfig, sendThroughProvider } from "@/lib/email/outbound-provider";
import type { SystemMailInput } from "@/lib/email/system-mail-types";
import { getPlatformMailer } from "@/lib/domains/platform";
import { chooseSystemSender, systemSenderCandidates } from "@/lib/email/system-sender-utils";
import { mailConnectors } from "@/plugins/generated-mail";

/**
 * Mail the application sends on its own behalf (password resets). It goes
 * straight through the send binding: no Sent copy, no contact upsert, no
 * webhooks, and the auto-generated headers mail systems expect.
 *
 * The From address is the primary mailbox of the first administrator on a
 * domain that can send; if no domain has sending enabled there is nothing to
 * send from, and the caller decides what to tell the user.
 */
export async function sendSystemEmail(env: CloudflareEnv, input: SystemMailInput): Promise<boolean> {
	const sender = await pickSystemSender(env, input.hostname);
	if (!sender) return false;

	const from = formatEmailAddress(sender.address, sender.name);
	await sendThroughProvider(env, await getOutboundProviderConfig(env, from), {
		from,
		to: [input.to],
		subject: input.subject,
		text: input.text,
		html: input.html,
		headers: {
			"Auto-Submitted": "auto-generated",
			"X-Auto-Response-Suppress": "All",
		},
	});
	return true;
}

type DomainSendingState = { provider: string; cloudflareSending: boolean; zoneId: string };

/**
 * Cloudflare sending only works once the zone's sending subdomain is enabled (a server mailer needs none);
 * Resend is verified per domain in Resend itself.
 */
export function canDomainSend(env: CloudflareEnv, domain: DomainSendingState): boolean {
	if (domain.provider === "none") return false;
	const mailer = getPlatformMailer(env);
	return domain.provider !== "cloudflare" || domain.cloudflareSending || mailer === "smtp" || (mailer === "api" && domain.zoneId === "manual");
}

/** Providers in this build that registered a system mail sender. */
export function registeredSystemSenders(): { provider: string; variable: string }[] {
	return mailConnectors.flatMap((connector) => (connector.systemMail ? [{ provider: connector.provider, variable: connector.systemMail.variable }] : []));
}

/** The configured sender (SYSTEM_EMAIL_FROM and the per-provider variables), when a domain can send from it. */
export async function pickConfiguredSystemSender(env: CloudflareEnv, hostname?: string): Promise<{ address: string; name: string } | null> {
	const candidates = systemSenderCandidates(env as unknown as Record<string, string | undefined>, registeredSystemSenders());
	if (!candidates.length) return null;
	const rows = await getDb(env)
		.select({ hostname: domains.hostname, provider: domains.sendingProvider, cloudflareSending: domains.sendingEnabled, zoneId: domains.zoneId })
		.from(domains)
		.where(ne(domains.sendingProvider, "none"))
		.limit(200);
	const chosen = chooseSystemSender(candidates, rows, (row) => canDomainSend(env, row), hostname);
	return chosen ? { address: chosen.address, name: chosen.name } : null;
}

export async function pickSystemSender(
	env: CloudflareEnv,
	hostname?: string,
): Promise<{ address: string; name: string } | null> {
	// A configured sender wins; without one (or when its domain cannot send) today's guess keeps reset mail working.
	const configured = await pickConfiguredSystemSender(env, hostname).catch((error) => {
		console.error("Reading the configured system mail sender failed", error);
		return null;
	});
	if (configured) return configured;
	// Email off: there are no mailboxes to guess from, so the configured variable is the only sender.
	if (!(await isEmailAppOn(env))) return null;
	const db = getDb(env);
	const rows = await db
		.select({
			localPart: mailboxes.localPart,
			displayName: mailboxes.displayName,
			hostname: domains.hostname,
			role: users.role,
			provider: domains.sendingProvider,
			cloudflareSending: domains.sendingEnabled,
			zoneId: domains.zoneId,
		})
		.from(mailboxes)
		.innerJoin(domains, eq(mailboxes.domainId, domains.id))
		.innerJoin(users, eq(mailboxes.userId, users.id))
		.where(and(
			ne(domains.sendingProvider, "none"),
			...(hostname ? [eq(domains.hostname, hostname.toLowerCase())] : []),
			eq(mailboxes.disabled, false),
			eq(users.disabled, false),
		))
		.orderBy(asc(mailboxes.createdAt))
		.limit(50);
	const canSend = (row: DomainSendingState) => canDomainSend(env, row);
	const usable = rows.filter(canSend);
	const chosen = usable.find((row) => row.role === "admin") ?? usable[0];
	if (chosen) return { address: `${chosen.localPart}@${chosen.hostname}`, name: chosen.displayName ?? "Mailflare" };

	// No enabled mailbox on a sending domain: system mail does not need one, so
	// send from no-reply@ on any domain whose provider can send.
	const sendingDomains = await db
		.select({ hostname: domains.hostname, provider: domains.sendingProvider, cloudflareSending: domains.sendingEnabled, zoneId: domains.zoneId })
		.from(domains)
		.where(and(
			ne(domains.sendingProvider, "none"),
			...(hostname ? [eq(domains.hostname, hostname.toLowerCase())] : []),
		))
		.limit(50);
	const domain = sendingDomains.find(canSend);
	return domain ? { address: `no-reply@${domain.hostname}`, name: "Mailflare" } : null;
}
