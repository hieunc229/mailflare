import type { TranslationKey } from "@/lib/i18n/types";
import { defaultTranslator, type Translator } from "@/lib/i18n/utils";
import { authFetch } from "@/lib/auth/client";
import type { DnsAuthRecord, DnsAuthStatus, DomainPreflightResponse, Domain, DomainPlatform } from "./types";
import { sendsThroughCloudflare } from "./platform-utils";

export const dnsAuthRecords: DnsAuthRecord[] = ["mx", "spf", "dkim", "dmarc"];

export const dnsAuthDescriptions = {
	mx: "dns.mx",
	spf: "dns.spf",
	dkim: "dns.dkim",
	dmarc: "dns.dmarc",
} satisfies Record<DnsAuthRecord, TranslationKey>;

export function getDnsAuthStatusLabel(status: DnsAuthStatus, t: Translator = defaultTranslator): string {
	switch (status) {
		case "ok":
			return t("dns.found");
		case "missing":
			return t("dns.missing");
		default:
			return t("dns.notVerified");
	}
}

export function getDnsAuthItemClass(status: DnsAuthStatus): string {
	switch (status) {
		case "ok":
			return "bg-green-50 text-green-800";
		case "missing":
			return "bg-red-50 text-red-800";
		default:
			return "bg-neutral-100 text-neutral-600";
	}
}

export async function checkDomain(hostname: string): Promise<DomainPreflightResponse> {
	const response = await authFetch("/api/domains/check", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ hostname }),
	});
	const data = (await response.json()) as Omit<DomainPreflightResponse, "ok">;
	return { ok: response.ok, ...data };
}

/** Whether the user last left a setup section open, as remembered by this browser; null when they never chose. */
export function readSectionOpen(key: string): boolean | null {
	try {
		const value = window.localStorage.getItem(`mailflare:domain-section:${key}`);
		return value === null ? null : value === "open";
	} catch {
		return null;
	}
}

export function writeSectionOpen(key: string, open: boolean | null): void {
	try {
		if (open === null) window.localStorage.removeItem(`mailflare:domain-section:${key}`);
		else window.localStorage.setItem(`mailflare:domain-section:${key}`, open ? "open" : "closed");
	} catch {
		// Private browsing or blocked storage: the choice just lasts until reload.
	}
}

/**
 * The records a domain needs here, besides the DKIM of Cloudflare sending. MX comes with the default receiver
 * (Cloudflare Email Routing, or the server and relay off Workers); Resend and SES check their records in their
 * cards. The apex SPF also covers default sending on a manual zone. DMARC protects every domain from spoofing.
 */
export function domainSetupRecords(domain: Domain): DnsAuthRecord[] {
	const manual = domain.zoneId === "manual" && !domain.dnsSkipped;
	const routed = domain.receivingProvider === "cloudflare";
	return [
		...(routed ? ["mx" as const] : []),
		...(routed || (manual && domain.sendingProvider === "cloudflare") ? ["spf" as const] : []),
		"dmarc",
	];
}

/** The records summarised on a domain's row: the setup list, plus DKIM when Cloudflare sends from its zone. */
export function domainSummaryRecords(domain: Domain, platform: DomainPlatform): DnsAuthRecord[] {
	const needed = domainSetupRecords(domain);
	if (domain.sendingProvider === "cloudflare" && domain.zoneId !== "manual" && sendsThroughCloudflare(platform)) needed.push("dkim");
	return dnsAuthRecords.filter((record) => needed.includes(record));
}
