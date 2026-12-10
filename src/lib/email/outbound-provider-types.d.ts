export type SendingProvider = "none" | "cloudflare" | "resend" | "ses" | "smtp";

/** The provider that sends for a domain, with what its connector needs to do it. */
export type OutboundProviderConfig = { provider: "cloudflare" | "resend" | "ses" | "smtp"; config: unknown };

export type OutboundProviderAttachment = {
	filename: string;
	type: string;
	content: ArrayBuffer;
	disposition: "attachment" | "inline";
	contentId?: string | null;
};

export type OutboundProviderMessage = {
	from: string;
	to: string[];
	cc?: string[];
	bcc?: string[];
	subject: string;
	html?: string;
	text?: string;
	headers?: Record<string, string>;
	attachments?: OutboundProviderAttachment[];
};
