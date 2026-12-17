import type { DomainPlatform } from "@/lib/domains/platform-types";

export type { DomainPlatform };

export type ProviderCopy = { titleKey: import("@/lib/i18n/types").TranslationKey; descriptionKey: import("@/lib/i18n/types").TranslationKey };

/** `none`, a provider that ships with Mailflare (cloudflare, resend, ses, smtp), or the id of a connector plugin. */
export type SendingProvider = string;
/** `none`, a provider that ships with Mailflare (cloudflare, resend, ses, imap), or the id of a connector plugin. */
export type ReceivingProvider = string;

/** A mail provider the build offers, from `GET /api/mail-providers`. */
export type MailProviderInfo = { id: string; name: string; description: string | null; sends: boolean; receives: boolean; builtin: boolean };

export type Domain = {
	id: string;
	hostname: string;
	status: string;
	routingEnabled: boolean;
	sendingEnabled: boolean;
	sendingRequested: boolean;
	sendingProvider: SendingProvider;
	receivingProvider: ReceivingProvider;
	zoneId: string;
	isPrimary?: boolean;
	/** Added by a user's "Send as" address: the domain only sends, nothing receives for it here. */
	sendAs?: boolean;
	/** Added with DNS skipped: the Cloudflare zone is attached on first setup. */
	dnsSkipped?: boolean;
	/** The admin chose "Ignore check": the inbox reminder stays quiet for this domain. */
	dnsCheckIgnored?: boolean;
	/** Set while the domain waits to be removed. */
	pendingDeletion?: import("@/lib/domains/deletion-types").PendingDomainDeletion | null;
};

export type DomainPreflight = {
	hostname: string;
	zone: { id: string; name: string };
};

export type DomainPreflightResponse = {
	ok: boolean;
	domain?: DomainPreflight;
	error?: string;
};

export type DnsRecord = {
	type?: string;
	name?: string;
	content?: string;
	priority?: number;
};

export type DnsAuthRecord = "mx" | "spf" | "dkim" | "dmarc";

export type DnsAuthStatus = "ok" | "missing" | "unknown";

export type DnsAuthCheck = {
	record: DnsAuthRecord;
	label: string;
	name: string;
	status: DnsAuthStatus;
	found: string[];
};

export type DomainDnsAudit = Record<DnsAuthRecord, DnsAuthCheck>;

export type DnsStatusSummary = {
	routing: { configured: boolean; missing: string[] };
	sending: { configured: boolean; records: string[] };
	auth?: Record<DnsAuthRecord, DnsAuthStatus>;
};

export type DomainDnsView = {
	routing: {
		records: DnsRecord[];
		missing: DnsRecord[];
		status?: string;
	};
	sending: DnsRecord[];
	sendingEnabled: boolean;
	dkimSelector?: string;
	sendingSubdomain?: { name: string; tag: string };
	audit?: DomainDnsAudit;
	setup?: import("@/lib/domains/setup-snapshot-types").DomainSetupSnapshot;
};

export type DomainDnsCache = Record<string, { domain: Domain; dns: DomainDnsView }>;

export type DomainDnsDetailsProps = {
	/** The Email app is off: show only the domain and its status, no mail settings or records. */
	mailOff?: boolean;
	platform: DomainPlatform;
	domain: Domain;
	dns: DomainDnsView;
	onSendingProviderChange?: (provider: SendingProvider) => void;
	sendingProviderBusy?: boolean;
	sendingProviderMessage?: string | null;
	onReceivingProviderChange?: (provider: ReceivingProvider) => void;
	receivingProviderBusy?: boolean;
	receivingProviderMessage?: string | null;
	/** Ask DNS and the providers again. */
	onRecheck: () => Promise<void>;
	recheckVersion: number;
	/** Reload the DNS view after a setup that changed the zone. */
	onDnsChanged?: () => void | Promise<void>;
	onSetup?: (record: DnsAuthRecord) => void;
	setupRecord?: DnsAuthRecord | null;
	setupMessage?: string | null;
};

export type DomainItemCardProps = {
	platform: DomainPlatform;
	item: Domain;
	dns?: DnsStatusSummary;
	dnsDetails?: DomainDnsView;
	onSendingProviderChange?: (provider: SendingProvider) => void;
	sendingProviderBusy?: boolean;
	sendingProviderMessage?: string | null;
	onReceivingProviderChange?: (provider: ReceivingProvider) => void;
	receivingProviderBusy?: boolean;
	receivingProviderMessage?: string | null;
	onDnsChanged?: () => void | Promise<void>;
	dnsLoading?: boolean;
	dnsError?: string | null;
	expanded?: boolean;
	removing: boolean;
	onRemove: (domain: Domain) => void;
	onKeep: (domain: Domain) => void;
	onIgnoreCheck: (domain: Domain, ignored: boolean) => void;
	onToggleDns: (id: string) => void;
	onRecheckDns: (id: string) => void;
	/** Same recheck, awaited by the button inside the details. */
	onRecheckAll: (id: string) => Promise<void>;
	recheckVersion: number;
	rechecking?: boolean;
	/** Only the primary admin may choose the primary domain. */
	canSetPrimary?: boolean;
	onSetPrimary: (domain: Domain) => void;
	settingPrimary?: boolean;
	onSetup?: (record: DnsAuthRecord) => void;
	setupRecord?: DnsAuthRecord | null;
	setupMessage?: string | null;
};

export type LoginEmailOffer = { current: string; next: string; renamesMailbox: boolean };

export type LoginEmailBlocked = {
	reason: import("@/lib/profile/login-email-types").LoginEmailBlock;
	current: string;
	next: string;
};

export type SetPrimaryPreview = { loginEmail: LoginEmailOffer | null; blocked: LoginEmailBlocked | null };

export type SetPrimaryOffer = SetPrimaryPreview & { domain: Domain };

export type SetPrimaryDialogProps = {
	/** Null while closed. */
	offer: SetPrimaryOffer | null;
	busy: boolean;
	onClose: () => void;
	onConfirm: (changeLoginEmail: boolean) => void;
};

export type ProviderCleanup = { title: string; busy: boolean; disabled: boolean; onClick: () => void };

export type ProviderSectionProps<T extends string> = {
	title: string;
	hint: string;
	/** true = set up, false = needs setup, null = unknown or no service selected. */
	ok: boolean | null;
	value: T | "none";
	options: { id: T; title: string; description: string }[];
	disabled?: boolean;
	onChange: (value: T | "none") => void;
	/** Unselected services that still have configuration. */
	cleanups: ProviderCleanup[];
	error?: string | null;
	/** Identifies this section when remembering whether it is open. */
	storageKey: string;
	/** Setup of the selected service. */
	children?: import("react").ReactNode;
};

export type CredentialRowProps = {
	ok: boolean;
	label: string;
	/** The environment variable that overrides this field. */
	envName?: string;
	/** Line under the label; defaults to the variable name. */
	hint?: string;
	/** Shown right after the label. */
	info?: import("react").ReactNode;
	/** Shown under the value. */
	note?: import("react").ReactNode;
	/** What Escape puts back. */
	resetValue?: string;
	badge?: import("react").ReactNode;
	surface?: string;
	value: string;
	/** How an existing value reads while not being edited; empty when there is none. */
	savedText: string;
	placeholder: string;
	secret?: boolean;
	list?: string;
	/** Read-only: the value comes from the environment. */
	fromEnvironment?: boolean;
	/** True while there is a typed change to save. */
	editing: boolean;
	busy: boolean;
	onChange: (value: string) => void;
	onSave: () => void;
	/** Shown in place of the save button when nothing is being edited. */
	extra?: import("react").ReactNode;
};

export type ProviderCheck = { id: string; label: string; title: string; ok: boolean };

export type ReceivingChecklistView = { steps: import("@/lib/aws/ses-receiving-types").ReceivingStep[]; ready: boolean; mx: string | null; restrictedKey?: boolean };

export type ReceivingStatusResponse = {
	credentials?: boolean;
	view?: { steps: import("@/lib/aws/ses-receiving-types").ReceivingStep[]; ready: boolean } | null;
};

export type SendingStatusResponse = { resendStatus?: string | null; sesVerified?: boolean | null };

export type DnsTableRecord = {
	type: string;
	name: string;
	value: string;
	priority?: number | null;
	status?: string;
};

export type RemoveDomainDialogProps = {
	domain: Domain;
	busy: boolean;
	onClose: () => void;
	onConfirm: (mailboxes: Record<string, import("@/lib/domains/deletion-types").MailboxRemovalChoice>) => void;
};
