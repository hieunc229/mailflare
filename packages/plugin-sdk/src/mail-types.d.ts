/*
 * The contract between Mailflare and a mail provider connector. Core keeps the URLs, permission checks, DNS,
 * suppression rules and intake; a connector holds everything that talks to its provider.
 */
import type { DomainRow } from "../../../src/lib/domains/types";
import type { OutboundProviderMessage } from "../../../src/lib/email/outbound-provider-types";
import type { ProviderVerdicts } from "../../../src/lib/spam/types";
import type { SuppressionEntry, SuppressionSource } from "../../../src/lib/deliverability/suppression-utils";
import type { CfDnsRecord } from "../../../src/lib/cloudflare-api.types";
import type { CloudflareDnsRecordCreate } from "../../../src/lib/cloudflare-dns.types";
import type { SystemMailInput } from "../../../src/lib/email/system-mail-types";

export type ConnectorProvider = "resend" | "ses";
export type ConnectorDomain = DomainRow;

export type { OutboundProviderMessage, ProviderVerdicts };
export type { OutboundProviderAttachment } from "../../../src/lib/email/outbound-provider-types";
export type { ReceivingStep, SesReceivingView } from "../../../src/lib/aws/ses-receiving-types";
export type { ResendDomainView } from "../../../src/lib/domains/resend-domain-types";
export type { ResendReceivingView } from "../../../src/lib/domains/resend-receiving-types";

/** What a connector can reach. Built by core for one connector at a time. */
export type MailHost = {
	/** The connector's declared environment variables, read only. */
	env: Readonly<Record<string, string | undefined>>;
	/** The installation's object storage: replay markers and provider intake objects. */
	bucket: R2Bucket;
	/** The connector's declared `app_settings` columns. */
	settings: {
		get<K extends string>(...keys: K[]): Promise<Record<K, string | null>>;
		set(values: Record<string, string | null>): Promise<void>;
	};
	/** DNS changes go through core; a connector never sees Cloudflare credentials. */
	dns: {
		isManaged(domain: ConnectorDomain): boolean;
		list(domain: ConnectorDomain, query: { type: string; name: string }): Promise<CfDnsRecord[]>;
		create(domain: ConnectorDomain, record: CloudflareDnsRecordCreate): Promise<void>;
		delete(domain: ConnectorDomain, recordId: string): Promise<void>;
		/** Throws core's MX conflict error unless `replace` is set. */
		publishMx(domain: ConnectorDomain, content: string, options: { replace: boolean; priority?: number | null }): Promise<void>;
		removeMx(domain: ConnectorDomain, matches: (content: string) => boolean): Promise<void>;
		hasMx(domain: ConnectorDomain, content: string): Promise<boolean | null>;
		hasMxMatching(domain: ConnectorDomain, matches: (target: string) => boolean): Promise<boolean | null>;
	};
	/** Saved provider answers shown on the Domains page. */
	states: {
		read<T>(domain: ConnectorDomain, kind: string, load: () => Promise<T>): Promise<T>;
		save(domain: ConnectorDomain, kind: string, value: unknown): Promise<void>;
		clear(domainId?: string): Promise<void>;
		saved(domain: ConnectorDomain): Promise<Record<string, unknown>>;
	};
	/** Hostnames of the domains that send through this provider. */
	domainsSendingThrough(): Promise<string[]>;
	/** Hands accepted mail to the normal intake. */
	intake(input: { from: string; recipients: string[]; raw: ArrayBuffer; headers?: Record<string, string>; verdicts?: ProviderVerdicts }): Promise<{ delivered: number; dropped: string | null }>;
	suppressions: {
		mode(): Promise<"off" | "record" | "enforce">;
		record(input: { sender: string; source: SuppressionSource; entries: SuppressionEntry[] }): Promise<number>;
	};
	/** System mail from a domain of this installation; false when none can send. */
	sendSystemEmail(input: SystemMailInput): Promise<boolean>;
};

export type ConnectorRouteInput = {
	request?: Request;
	/** Set on per-domain routes, after core checked the caller may use the domain. */
	domain?: ConnectorDomain;
	/** The signed-in administrator, when core required one. */
	userEmail?: string;
	/** Public origin of this installation. */
	origin?: string;
};

export type MailConnector<Config = unknown> = {
	provider: ConnectorProvider;
	name: string;
	/** Environment variables reachable through `host.env`. */
	env: string[];
	/** `app_settings` columns (schema property names) reachable through `host.settings`. */
	settings: string[];
	/** Throws when the provider is selected but not configured. */
	configure(host: MailHost): Promise<Config>;
	/** Returns the Message-ID replies will carry. */
	send(config: Config, message: OutboundProviderMessage, idempotencyKey?: string): Promise<{ messageId: string }>;
	sending: {
		remove(host: MailHost, domain: ConnectorDomain): Promise<void>;
	};
	receiving: {
		setup(host: MailHost, domain: ConnectorDomain, origin: string, options: { replaceMx: boolean }): Promise<void>;
		/** Null when the provider has no credentials yet. */
		view(host: MailHost, domain: ConnectorDomain, origin: string): Promise<unknown>;
		/** Whether the domain still has receiving configuration; null when that cannot be told. */
		presence(host: MailHost, domain: ConnectorDomain): Promise<boolean | null>;
		remove(host: MailHost, domain: ConnectorDomain): Promise<void>;
	};
	/** Provider-specific endpoints. Core owns the URL and the permission check, the connector the answer. */
	routes: Record<string, (host: MailHost, input: ConnectorRouteInput) => Promise<Response>>;
	/** Extra functions core pages read, by name. */
	// Each query has its own arguments.
	// eslint-disable-next-line typescript/no-explicit-any
	queries: Record<string, (host: MailHost, ...args: any[]) => Promise<unknown>>;
};
