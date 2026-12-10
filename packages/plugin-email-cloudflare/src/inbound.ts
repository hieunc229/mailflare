import type { IncomingMailAdapter } from "@mailflare/plugin-sdk/mail";

/** Wraps the live `ForwardableEmailMessage` of the Worker's `email` export, the only place reject and forward exist. */
export function adaptCloudflareMessage(input: unknown): IncomingMailAdapter {
	const message = input as ForwardableEmailMessage;
	return {
		from: message.from,
		to: message.to,
		headers: Object.fromEntries(message.headers),
		rawSize: message.rawSize,
		raw: () => new Response(message.raw).arrayBuffer(),
		reject: (reason) => message.setReject(reason),
		forward: async (destination, headers) => {
			await message.forward(destination, new Headers(headers));
		},
	};
}
