/*
 * The address system mail (password reset) is sent from. One shared variable, `SYSTEM_EMAIL_FROM`, and one per
 * provider that overrides it for that provider only (`CF_SYSTEM_EMAIL_FROM`, `RESEND_SYSTEM_EMAIL_FROM`,
 * `SES_SYSTEM_EMAIL_FROM`, `SMTP_SYSTEM_EMAIL_FROM`). A provider never reads another provider's variable.
 * See implementations/APP-PLUGINS.md, "System mail".
 */
export const SHARED_SYSTEM_FROM = "SYSTEM_EMAIL_FROM";

export type SystemSenderCandidate = { provider: string; variable: string; address: string; name: string; hostname: string };

/** `no-reply@example.com` or `Mailflare <no-reply@example.com>`; null when it is not an address. */
export function parseSystemFrom(value: string | undefined | null): { address: string; name: string | null; hostname: string } | null {
	const text = value?.trim();
	if (!text) return null;
	const angled = /^(?:"?([^"<]*?)"?\s*)?<([^<>\s]+)>$/.exec(text);
	const address = (angled ? angled[2] : text).toLowerCase();
	if (!/^[^\s@<>"]+@[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(address)) return null;
	const name = angled?.[1]?.trim() || null;
	return { address, name, hostname: address.slice(address.indexOf("@") + 1) };
}

/**
 * One candidate per provider that registered a sender: its own variable, else the shared one. The domain the
 * address is on must send through that same provider, which the caller checks.
 */
export function systemSenderCandidates(env: Readonly<Record<string, string | undefined>>, senders: { provider: string; variable: string }[]): SystemSenderCandidate[] {
	const candidates: SystemSenderCandidate[] = [];
	for (const { provider, variable } of senders) {
		const own = parseSystemFrom(env[variable]);
		const parsed = own ?? parseSystemFrom(env[SHARED_SYSTEM_FROM]);
		if (!parsed) continue;
		candidates.push({ provider, variable: own ? variable : SHARED_SYSTEM_FROM, address: parsed.address, name: parsed.name ?? "Mailflare", hostname: parsed.hostname });
	}
	return candidates;
}

/** The first candidate whose domain sends through the candidate's own provider and can send. */
export function chooseSystemSender<D extends { hostname: string; provider: string }>(
	candidates: SystemSenderCandidate[],
	domains: D[],
	canSend: (domain: D) => boolean,
	hostname?: string,
): SystemSenderCandidate | null {
	for (const candidate of candidates) {
		if (hostname && candidate.hostname !== hostname.toLowerCase()) continue;
		const domain = domains.find((row) => row.hostname.toLowerCase() === candidate.hostname);
		if (domain && domain.provider === candidate.provider && canSend(domain)) return candidate;
	}
	return null;
}
