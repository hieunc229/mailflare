import type { MailHost, OutboundProviderMessage } from "@mailflare/plugin-sdk/mail";
import { buildMime } from "@mailflare/plugin-sdk/mime";
import { examine, quote, type ImapSession } from "./client";
import { listFolders } from "./folders";

const PREFIX = "imap-state/outbox/";
const BATCH = 10;

const bracketed = (messageId: string) => `<${messageId.replace(/^<|>$/g, "")}>`;

/** Keeps the copy in storage until the server has it, so a mail server that is down loses nothing. */
export async function queueSentCopy(host: MailHost, message: OutboundProviderMessage, messageId: string): Promise<void> {
	const id = bracketed(messageId);
	const raw = buildMime(message, id, { bcc: true });
	await host.bucket.put(`${PREFIX}${crypto.randomUUID()}.eml`, raw, { customMetadata: { messageId: id } });
}

/** Uploads waiting copies into the server's Sent folder. */
export async function uploadSentCopies(host: MailHost, session: ImapSession): Promise<void> {
	const { objects } = await host.bucket.list({ prefix: PREFIX, limit: BATCH });
	if (!objects.length) return;
	let folder = (await listFolders(session)).find((item) => item.role === "sent")?.path;
	if (!folder) {
		folder = "Sent";
		await session.command(`CREATE ${quote(folder)}`);
	}
	await examine(session, folder);
	for (const { key } of objects) {
		const object = await host.bucket.get(key);
		if (!object) continue;
		const bytes = new Uint8Array(await object.arrayBuffer());
		const id = new TextDecoder().decode(bytes.subarray(0, 1024)).match(/^Message-ID: (.+)$/im)?.[1]?.trim();
		// Some servers (Gmail) file what their own SMTP sends, so look before adding a second copy.
		const found = id ? await session.command(`UID SEARCH HEADER Message-ID ${quote(id)}`) : [];
		if (!found.some((line) => /^\* SEARCH \d/.test(line))) await session.append(folder, "\\Seen", bytes);
		await host.bucket.delete(key);
	}
}
