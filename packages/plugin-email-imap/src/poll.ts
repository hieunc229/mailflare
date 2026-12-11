import type { MailHost } from "@mailflare/plugin-sdk/mail";
import { getEmailAddressList } from "@mailflare/plugin-sdk/mail";
import { MAX_MESSAGE_BYTES, openImap, type ImapConfig } from "./client";

const BATCH = 25;
const STATE_KEY = "imap-state/cursor.json";

type Cursor = { uidValidity: number; lastUid: number };

async function readCursor(host: MailHost): Promise<Cursor | null> {
	const object = await host.bucket.get(STATE_KEY);
	if (!object) return null;
	try {
		return (await object.json()) as Cursor;
	} catch {
		return null;
	}
}

const saveCursor = (host: MailHost, cursor: Cursor) => host.bucket.put(STATE_KEY, JSON.stringify(cursor));

/** Header block as lower-case name to unfolded values; headers can repeat, so each name holds a list. */
export function readHeaders(raw: Uint8Array): Map<string, string[]> {
	const end = raw.findIndex((_, index) => raw[index] === 13 && raw[index + 1] === 10 && raw[index + 2] === 13 && raw[index + 3] === 10);
	const text = new TextDecoder().decode(raw.subarray(0, end < 0 ? Math.min(raw.length, 64 * 1024) : end)).replace(/\r\n[ \t]+/g, " ");
	const headers = new Map<string, string[]>();
	for (const line of text.split("\r\n")) {
		const colon = line.indexOf(":");
		if (colon < 1) continue;
		const name = line.slice(0, colon).trim().toLowerCase();
		headers.set(name, [...(headers.get(name) ?? []), line.slice(colon + 1).trim()]);
	}
	return headers;
}

/** The addresses this message was delivered to: what the receiving server recorded first, then the visible recipients. */
export function recipientsOf(headers: Map<string, string[]>): string[] {
	const names = ["x-original-to", "delivered-to", "x-envelope-to", "envelope-to", "to", "cc"];
	return [...new Set(names.flatMap((name) => (headers.get(name) ?? []).flatMap((value) => getEmailAddressList(value))).map((address) => address.toLowerCase()))];
}

/**
 * Fetches mail that arrived since the last run and hands it to intake. The first run only records where the mailbox
 * ends, so existing mail is not imported. The cursor moves after each message, so a failure repeats at most one.
 */
export async function pollImap(host: MailHost, config: ImapConfig): Promise<void> {
	const { session, uidValidity, uidNext } = await openImap(config);
	try {
		let cursor = await readCursor(host);
		if (!cursor || cursor.uidValidity !== uidValidity) {
			await saveCursor(host, { uidValidity, lastUid: Math.max(0, uidNext - 1) });
			return;
		}
		const found = await session.command(`UID SEARCH UID ${cursor.lastUid + 1}:*`);
		const uids = found
			.flatMap((line) => (line.startsWith("* SEARCH") ? line.slice(8).trim().split(/\s+/) : []))
			.map(Number)
			.filter((uid) => Number.isInteger(uid) && uid > cursor!.lastUid)
			.sort((a, b) => a - b)
			.slice(0, BATCH);
		for (const uid of uids) {
			let raw: Uint8Array | null = null;
			const size = Number((await session.command(`UID FETCH ${uid} (RFC822.SIZE)`)).map((line) => line.match(/RFC822\.SIZE (\d+)/i)?.[1]).find(Boolean) ?? 0);
			if (size && size <= MAX_MESSAGE_BYTES) {
				await session.command(`UID FETCH ${uid} (BODY.PEEK[])`, (_line, bytes) => { raw = bytes; });
			}
			if (raw) {
				const bytes: Uint8Array = raw;
				const headers = readHeaders(bytes);
				const recipients = recipientsOf(headers);
				const sender = (getEmailAddressList(headers.get("return-path")?.[0] ?? "")[0] ?? getEmailAddressList(headers.get("from")?.[0] ?? "")[0] ?? "").toLowerCase();
				if (recipients.length && sender) {
					await host.intake({
						from: sender,
						recipients,
						raw: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
						headers: Object.fromEntries([...headers].map(([name, values]) => [name, values[0]])),
					});
				}
			}
			cursor = { uidValidity, lastUid: uid };
			await saveCursor(host, cursor);
		}
		await session.write("A99 LOGOUT\r\n").catch(() => undefined);
	} finally {
		await session.close();
	}
}
