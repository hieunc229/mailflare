/** `none`, or the id of a sending connector: `cloudflare`, `resend`, `ses`, `smtp`, or any connector plugin in the build. */
export type SendingProvider = string;

/** The provider that sends for a domain, with what its connector needs to do it. */
export type OutboundProviderConfig = { provider: string; config: unknown };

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
