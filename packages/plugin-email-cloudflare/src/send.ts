import type { OutboundProviderMessage } from "@mailflare/plugin-sdk/mail";

/** The `EMAIL` binding of the Worker (Cloudflare Email Sending), or the self-hosted runtime's stand-in for it. */
export type CloudflareSendConfig = { email: { send(message: Record<string, unknown>): Promise<{ messageId: string }> } };

export async function sendWithCloudflare({ email }: CloudflareSendConfig, message: OutboundProviderMessage): Promise<{ messageId: string }> {
	const response = await email.send({
		from: message.from,
		to: message.to,
		...(message.cc?.length ? { cc: message.cc } : {}),
		...(message.bcc?.length ? { bcc: message.bcc } : {}),
		subject: message.subject,
		headers: message.headers && Object.keys(message.headers).length ? message.headers : undefined,
		html: message.html,
		text: message.text,
		attachments: message.attachments?.map((attachment) =>
			attachment.disposition === "inline" && attachment.contentId
				? { filename: attachment.filename, type: attachment.type, content: attachment.content, disposition: "inline" as const, contentId: attachment.contentId }
				: { filename: attachment.filename, type: attachment.type, content: attachment.content, disposition: "attachment" as const },
		),
	});
	return { messageId: response.messageId };
}
