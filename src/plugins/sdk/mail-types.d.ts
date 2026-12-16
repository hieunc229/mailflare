/*
 * The contract between Mailflare and a mail provider connector. Core keeps the URLs, permission checks, DNS,
 * suppression rules and intake; a connector holds everything that talks to its provider.
 */
import type { DomainRow } from "../../lib/domains/types";
import type { OutboundProviderMessage } from "../../lib/email/outbound-provider-types";
import type { ProviderVerdicts } from "../../lib/spam/types";
import type { SuppressionEntry, SuppressionSource } from "../../lib/deliverability/suppression-utils";
import type { CfDnsRecord } from "../../lib/cloudflare-api.types";
import type { CloudflareDnsRecordCreate } from "../../lib/cloudflare-dns.types";
import type { SystemMailInput } from "../../lib/email/system-mail-types";

/**
 * A provider's id: the name saved on a domain (`sending_provider`, `receiving_provider`). The five that ship with
 * Mailflare are `cloudflare`, `resend`, `ses`, `smtp` and `imap`; a connector plugin in the build adds its own.
 * Lower-case letters, digits and hyphens, starting with a letter. It never changes once a domain uses it.
 */
export type ConnectorProvider = string;

/** What a connector answers when the Domains page asks whether a direction works. `detail` is shown beside a success. */
export type ConnectorCheck = { ok: boolean; error?: string; detail?: string };
export type ConnectorDomain = DomainRow;

/** What a folder on a mail server holds. `custom` is one the user made. */
export type MailFolderRole = "inbox" | "sent" | "drafts" | "spam" | "trash" | "archive" | "custom";

export type { OutboundProviderMessage, ProviderVerdicts };
export type { OutboundProviderAttachment } from "../../lib/email/outbound-provider-types";
export type { ReceivingStep, SesReceivingView } from "../../lib/aws/ses-receiving-types";
export type { ResendDomainView } from "../../lib/domains/resend-domain-types";
export type { ResendReceivingView } from "../../lib/domains/resend-receiving-types";

/** A TCP connection to a mail server, from the platform's own sockets (Workers) or Node's. */
export type MailSocket = {
	readable: ReadableStream<Uint8Array>;
	writable: WritableStream<Uint8Array>;
	/** Upgrades a connection opened with `tls: "starttls"` to TLS and returns the secured socket. */
	startTls(): MailSocket;
	close(): Promise<void>;
};

export type MailSocketOptions = {
	hostname: string;
	port: number;
	/** `on` is TLS from the first byte, `starttls` upgrades later, `off` stays plain. */
	tls: "on" | "starttls" | "off";
};

/** What a connector can reach. Built by core for one connector at a time. */
export type MailHost = {
	/** The connector's declared environment variables, read only. */
	env: Readonly<Record<string, string | undefined>>;
	/** The connector's declared Worker bindings (such as `EMAIL`), as the platform provides them. */
	bindings: Readonly<Record<string, unknown>>;
	/** Opens a TCP connection. The host name comes from the administrator's own settings, never from mail. */
	connect(options: MailSocketOptions): Promise<MailSocket>;
	/** The installation's object storage: replay markers, provider intake objects and polling state. */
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
	/**
	 * Stores a message that is already filed on the provider (Sent, Drafts, a custom folder) without treating it as new
	 * mail: no rules, spam check, notification or webhook. False when it is already here or no mailbox owns it.
	 */
	importMessage(input: { role: MailFolderRole; folder: string; raw: ArrayBuffer; read: boolean; starred: boolean }): Promise<boolean>;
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

/**
 * One live inbound message as the platform hands it over (a Worker `ForwardableEmailMessage`). Core decides what to
 * do with it (store, reject, forward); the adapter only reads it and carries out that decision.
 */
export type IncomingMailAdapter = {
	from: string;
	to: string;
	/** Header values by lower-case name. */
	headers: Record<string, string>;
	rawSize: number;
	raw(): Promise<ArrayBuffer>;
	/** Permanent failure: the sender gets a bounce. Throwing instead is a temporary failure they retry. */
	reject(reason: string): void;
	forward(destination: string, headers: Record<string, string>): Promise<void>;
};

export type MailConnector<Config = unknown> = {
	provider: ConnectorProvider;
	name: string;
	/** One sentence under the name in the Domains page's provider list. */
	description?: string;
	/** Can send mail. Default true; an incoming-only connector (such as IMAP) sets false. */
	sends?: boolean;
	/** Can receive mail. Default true; a send-only connector (such as SMTP) sets false. */
	receives?: boolean;
	/**
	 * Whether setting up receiving changes the domain's DNS (its MX). Default true. A connector that fetches from a
	 * mailbox elsewhere (IMAP) sets false: core then skips the MX conflict check and the MTA-STS guard for it.
	 */
	dns?: boolean;
	/**
	 * Adds this connector to the system's "system mail senders" register. `variable` is the environment variable
	 * that overrides `SYSTEM_EMAIL_FROM` for this provider only. Providers without it cannot send system mail.
	 */
	systemMail?: { variable: string };
	/**
	 * How this provider can send for an address outside the installation ("Send as"), besides the user's own SMTP
	 * login. `code` sends from an address whose inbox the user proved; `dns` from a domain set up on the provider by
	 * DNS records. Leave it out when the provider only sends for domains it manages itself.
	 */
	sendAs?: { methods: ("code" | "dns")[] };
	/** Environment variables reachable through `host.env`. */
	env: string[];
	/** Worker bindings reachable through `host.bindings`. */
	bindings?: string[];
	/** `app_settings` columns (schema property names) reachable through `host.settings`. */
	settings: string[];
	/** Throws when the provider is selected but not configured. */
	configure(host: MailHost): Promise<Config>;
	/** Returns the Message-ID replies will carry. */
	send(config: Config, message: OutboundProviderMessage, idempotencyKey?: string): Promise<{ messageId: string }>;
	sending: {
		remove(host: MailHost, domain: ConnectorDomain): Promise<void>;
		/**
		 * Whether sending works for this domain, shown on the Domains page. Without it the page runs `configure` and
		 * reports its error. `recheck` asks the provider again instead of answering from a saved result.
		 */
		check?(host: MailHost, domain: ConnectorDomain, options: { recheck: boolean }): Promise<ConnectorCheck>;
	};
	/**
	 * For a provider that has no webhook: core calls this every five minutes while a domain receives through it, and
	 * the connector fetches new mail and hands it to `host.intake`. Throwing leaves the connector's own cursor where it was.
	 */
	poll?: (host: MailHost) => Promise<void>;
	/**
	 * Files a copy of a message Mailflare sent on the provider. Called after any provider sends from a domain that
	 * receives through this one. `messageId` is the one replies will carry.
	 */
	saveSent?: (host: MailHost, message: OutboundProviderMessage, messageId: string) => Promise<void>;
	/** For a platform that delivers mail to the Worker itself (Cloudflare Email Routing). */
	inbound?: { adapt(message: unknown): IncomingMailAdapter };
	receiving: {
		/** Sets receiving up for a domain (DNS, webhooks, rules). May be left empty for a connector that needs nothing. */
		setup(host: MailHost, domain: ConnectorDomain, origin: string, options: { replaceMx: boolean }): Promise<void>;
		/** Whether receiving works for this domain, shown on the Domains page. Without it the page uses `presence`. */
		check?(host: MailHost, domain: ConnectorDomain, options: { recheck: boolean; origin: string }): Promise<ConnectorCheck>;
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
