export type SendAsMethod = "code" | "dns" | "smtp";

export type SendAsAddress = {
	id: string;
	address: string;
	name: string | null;
	replyTo: string | null;
	method: SendAsMethod | null;
	status: "pending" | "verified";
	smtpHost: string | null;
	domain: string | null;
	createdAt: string;
};

export type SendAsOptions = {
	enabled: boolean;
	providerConfigured: boolean;
	methods: { code: boolean; dns: boolean; smtp: boolean };
	/** DNS exists for this provider but only people who manage domains may use it. */
	dnsAdminOnly?: boolean;
	encryptionReady: boolean;
};

export type SendAsAddForm = { address: string; name: string; replyTo: string };

export type SendAsSmtpForm = {
	host: string;
	port: string;
	security: "tls" | "starttls";
	username: string;
	password: string;
};

export type SendAsDns = {
	status: string;
	verified: boolean;
	registered: boolean;
	dnsManaged: boolean;
	missingDns: number | null;
	records: { type: string; name: string; value: string; priority: number | null; status?: string }[];
	provider: string;
};
