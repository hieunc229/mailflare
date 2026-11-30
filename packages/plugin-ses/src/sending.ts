import type { SesSendingView } from "@mailflare/plugin-sdk/aws";
import type { ConnectorDomain, MailHost } from "@mailflare/plugin-sdk/mail";
import { requireAwsConfig } from "./config";
import { attachSesFeedToIdentity } from "./feed";
import { createSesIdentity, deleteSesIdentity, getSesAccount, getSesIdentity } from "./ses";

const same = (a: string, b: string) => a.trim().toLowerCase().replace(/\.$/, "") === b.trim().toLowerCase().replace(/\.$/, "");

async function missingRecords(host: MailHost, domain: ConnectorDomain, records: { name: string; value: string }[]): Promise<number | null> {
	if (!host.dns.isManaged(domain)) return null;
	try {
		const present = await Promise.all(records.map(async (record) => {
			const existing = await host.dns.list(domain, { type: "CNAME", name: record.name });
			return existing.some((item) => same(item.content ?? "", record.value));
		}));
		return present.filter((exists) => !exists).length;
	} catch { return null; }
}

async function view(host: MailHost, domain: ConnectorDomain): Promise<SesSendingView> {
	const config = await requireAwsConfig(host);
	const [identity, account] = await Promise.all([
		getSesIdentity(config, domain.hostname),
		getSesAccount(config).catch(() => null),
	]);
	return {
		registered: identity.registered,
		verified: identity.verified,
		dkimStatus: identity.dkimStatus,
		records: identity.records,
		dnsManaged: host.dns.isManaged(domain),
		missingDns: identity.registered ? await missingRecords(host, domain, identity.records) : null,
		productionAccess: account?.productionAccess ?? null,
		region: config.region,
	};
}

export const getSesSendingView = view;

/** Registers the domain identity in SES and publishes its DKIM CNAMEs to the Cloudflare zone. */
export async function setupSesSending(host: MailHost, domain: ConnectorDomain): Promise<SesSendingView> {
	const config = await requireAwsConfig(host);
	const identity = await createSesIdentity(config, domain.hostname);
	if (host.dns.isManaged(domain)) {
		for (const record of identity.records) {
			const existing = await host.dns.list(domain, { type: "CNAME", name: record.name });
			if (existing.some((item) => same(item.content ?? "", record.value))) continue;
			await host.dns.create(domain, { type: "CNAME", name: record.name, content: record.value, ttl: 3600, proxied: false });
		}
	}
	// Bounce and complaint feed, when enabled: best effort, sending works without it.
	await attachSesFeedToIdentity(host, domain.hostname);
	return view(host, domain);
}

export async function removeSesSending(host: MailHost, domain: ConnectorDomain): Promise<void> {
	const config = await requireAwsConfig(host);
	const identity = await getSesIdentity(config, domain.hostname);
	if (host.dns.isManaged(domain)) {
		for (const record of identity.records) {
			for (const item of await host.dns.list(domain, { type: "CNAME", name: record.name })) {
				if (item.id && same(item.content ?? "", record.value)) await host.dns.delete(domain, item.id);
			}
		}
	}
	await deleteSesIdentity(config, domain.hostname);
}
