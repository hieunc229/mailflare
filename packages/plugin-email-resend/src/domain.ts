import { isInboundSmtpMx, type ConnectorDomain, type MailHost, type ResendDomainView } from "@mailflare/plugin-sdk/mail";
import { createResendDomain, deleteResendDomain, findResendDomain, getResendDomain, resendClient, updateResendCapabilities, verifyResendDomain } from "./api";
import type { ResendDomain, ResendDomainRecord } from "./api-types";
import { getResendClient, getResendKeyStatus } from "./key";

/** Records for sending only; the apex MX for receiving belongs to the receiving setup. */
const sendingRecords = (records: ResendDomainRecord[] | undefined) => (records ?? []).filter((record) => !(record.type === "MX" && isInboundSmtpMx(record.value)));

function toView(domain: ResendDomain | null, zoneManaged: boolean, missingDns: number | null = null): ResendDomainView {
	return {
		missingDns,
		registered: !!domain,
		status: domain?.status ?? "not_registered",
		records: sendingRecords(domain?.records).map((record) => ({
			record: record.record,
			type: record.type,
			name: record.name,
			value: record.value,
			priority: record.priority ?? null,
			status: record.status ?? "unknown",
		})),
		dnsManaged: zoneManaged,
	};
}

export async function getResendDomainView(host: MailHost, domain: ConnectorDomain): Promise<ResendDomainView> {
	const client = await getResendClient(host);
	return viewFor(host, domain, await findResendDomain(client, domain.hostname));
}

async function viewFor(host: MailHost, domain: ConnectorDomain, resend: ResendDomain | null): Promise<ResendDomainView> {
	return toView(resend, host.dns.isManaged(domain), resend ? await countMissingRecords(host, domain, sendingRecords(resend.records)) : null);
}

const stripQuotes = (value: string) => value.replace(/^"|"$/g, "").trim().toLowerCase().replace(/\.$/, "");

/**
 * The domain's status in Resend ("verified", "pending", ... or "not_registered");
 * null when that cannot be checked (no key, or a send-only key).
 */
export async function getResendDomainStatus(host: MailHost, domain: ConnectorDomain): Promise<string | null> {
	const { apiKey } = await getResendKeyStatus(host);
	if (!apiKey) return null;
	const client = resendClient(host.env, apiKey);
	try {
		const resend = await findResendDomain(client, domain.hostname);
		// A domain added only for receiving has no sending setup.
		return !resend || resend.capabilities?.sending === "disabled" ? "not_registered" : resend.status;
	}
	catch { return null; }
}

async function deleteRecordsFromZone(host: MailHost, domain: ConnectorDomain, records: ResendDomainRecord[]): Promise<void> {
	if (!host.dns.isManaged(domain)) return;
	for (const record of records) {
		const existing = await host.dns.list(domain, { type: record.type, name: absoluteName(record, domain.hostname) });
		for (const item of existing) {
			if (item.id && stripQuotes(item.content ?? "") === stripQuotes(record.value)) await host.dns.delete(domain, item.id);
		}
	}
}

/**
 * Removes Resend's sending setup. The Resend domain also carries receiving, so
 * when the domain still receives through Resend only sending is switched off.
 */
export async function removeResendConfig(host: MailHost, domain: ConnectorDomain): Promise<void> {
	const client = await getResendClient(host);
	const resend = await findResendDomain(client, domain.hostname);
	if (!resend) return;
	if (domain.receivingProvider === "resend") {
		await deleteRecordsFromZone(host, domain, sendingRecords(resend.records));
		await updateResendCapabilities(client, resend.id, { sending: false });
		return;
	}
	await deleteRecordsFromZone(host, domain, resend.records ?? []);
	await deleteResendDomain(client, resend.id);
}

/** Resend lists names relative to the domain; Cloudflare needs them absolute. */
function absoluteName(record: ResendDomainRecord, hostname: string): string {
	const name = record.name.trim();
	if (!name || name === "@") return hostname;
	return name.endsWith(`.${hostname}`) || name === hostname ? name : `${name}.${hostname}`;
}

async function recordExists(host: MailHost, domain: ConnectorDomain, record: ResendDomainRecord): Promise<boolean> {
	const existing = await host.dns.list(domain, { type: record.type, name: absoluteName(record, domain.hostname) });
	return existing.some((item) => stripQuotes(item.content ?? "") === stripQuotes(record.value));
}

/** How many of Resend's records are absent from the zone; null when DNS is not ours to read. */
async function countMissingRecords(host: MailHost, domain: ConnectorDomain, records: ResendDomainRecord[]): Promise<number | null> {
	if (!host.dns.isManaged(domain)) return null;
	try {
		const present = await Promise.all(records.map((record) => recordExists(host, domain, record)));
		return present.filter((exists) => !exists).length;
	} catch { return null; }
}

async function publishRecords(host: MailHost, domain: ConnectorDomain, records: ResendDomainRecord[]): Promise<void> {
	for (const record of records) {
		if (await recordExists(host, domain, record)) continue;
		const name = absoluteName(record, domain.hostname);
		const ttl = 3600;
		if (record.type === "MX") {
			await host.dns.create(domain, { type: "MX", name, content: record.value, priority: record.priority ?? 10, ttl });
		} else if (record.type === "CNAME") {
			await host.dns.create(domain, { type: "CNAME", name, content: record.value, ttl, proxied: false });
		} else {
			await host.dns.create(domain, { type: "TXT", name, content: record.value, ttl });
		}
	}
}

/**
 * Registers the domain with Resend if needed, writes its DNS records to the
 * Cloudflare zone (when Mailflare manages it) and asks Resend to verify.
 */
export async function setupResendDomain(host: MailHost, domain: ConnectorDomain): Promise<ResendDomainView> {
	const client = await getResendClient(host);
	const managed = host.dns.isManaged(domain);
	let resend = await findResendDomain(client, domain.hostname);
	if (!resend) {
		const created = await createResendDomain(client, domain.hostname, { sending: true, receiving: domain.receivingProvider === "resend" });
		resend = await getResendDomain(client, created.id);
	} else if (resend.capabilities?.sending === "disabled") {
		// The domain was added for receiving only; sending needs its own DKIM and SPF.
		await updateResendCapabilities(client, resend.id, { sending: true });
		resend = await getResendDomain(client, resend.id);
	}
	if (managed) await publishRecords(host, domain, sendingRecords(resend.records));
	await verifyResendDomain(client, resend.id);
	return viewFor(host, domain, await getResendDomain(client, resend.id));
}

export async function verifyResendDomainView(host: MailHost, domain: ConnectorDomain): Promise<ResendDomainView> {
	const client = await getResendClient(host);
	const resend = await findResendDomain(client, domain.hostname);
	if (!resend) return viewFor(host, domain, null);
	await verifyResendDomain(client, resend.id);
	return viewFor(host, domain, await getResendDomain(client, resend.id));
}
