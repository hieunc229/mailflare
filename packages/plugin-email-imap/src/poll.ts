import type { MailHost } from "@mailflare/plugin-sdk/mail";
import { getEmailAddressList } from "@mailflare/plugin-sdk/mail";
import { examine, MAX_MESSAGE_BYTES, openImap, type ImapConfig, type ImapSession } from "./client";
import { listFolders } from "./folders";
import { uploadSentCopies } from "./outbox";

const BATCH = 25;
/** Across all folders in one run; the rest waits five minutes. */
const RUN_LIMIT = 100;
const STATE_KEY = "imap-state/cursor.json";

type Cursor = { uidValidity: number; lastUid: number };
/** The inbox cursor sits at the top, as it did when only one folder was read. */
type State = Partial<Cursor> & {
	folders?: Record<string, Cursor>;
	/** Set once the folders that already existed have been recorded; a folder seen later is read from its start. */
	listed?: boolean;
};

async function readState(host: MailHost): Promise<State> {
	const object = await host.bucket.get(STATE_KEY);
	if (!object) return {};
	try {
		return (await object.json()) as State;
	} catch {
		return {};
	}
}

const saveState = (host: MailHost, state: State) => host.bucket.put(STATE_KEY, JSON.stringify(state));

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

const messageIdOf = (headers: Map<string, string[]>) => headers.get("message-id")?.[0]?.replace(/^<|>$/g, "");

async function deliver(host: MailHost, bytes: Uint8Array, headers: Map<string, string[]>): Promise<void> {
	const recipients = recipientsOf(headers);
	const sender = (getEmailAddressList(headers.get("return-path")?.[0] ?? "")[0] ?? getEmailAddressList(headers.get("from")?.[0] ?? "")[0] ?? "").toLowerCase();
	if (!recipients.length || !sender) return;
	await host.intake({
		from: sender,
		recipients,
		raw: toArrayBuffer(bytes),
		headers: Object.fromEntries([...headers].map(([name, values]) => [name, values[0]])),
	});
}

const toArrayBuffer = (bytes: Uint8Array) => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;

/** Reads what arrived in the open folder after the cursor, oldest first, and returns how many it looked at. */
async function readNew(session: ImapSession, cursor: Cursor, limit: number, handle: (uid: number, bytes: Uint8Array) => Promise<void>, moved: () => Promise<unknown>): Promise<number> {
	const found = await session.command(`UID SEARCH UID ${cursor.lastUid + 1}:*`);
	const uids = found
		.flatMap((line) => (line.startsWith("* SEARCH") ? line.slice(8).trim().split(/\s+/) : []))
		.map(Number)
		.filter((uid) => Number.isInteger(uid) && uid > cursor.lastUid)
		.sort((a, b) => a - b)
		.slice(0, limit);
	for (const uid of uids) {
		let raw: Uint8Array | null = null;
		const size = Number((await session.command(`UID FETCH ${uid} (RFC822.SIZE)`)).map((line) => line.match(/RFC822\.SIZE (\d+)/i)?.[1]).find(Boolean) ?? 0);
		if (size && size <= MAX_MESSAGE_BYTES) {
			await session.command(`UID FETCH ${uid} (BODY.PEEK[])`, (_line, bytes) => { raw = bytes; });
		}
		if (raw) await handle(uid, raw);
		cursor.lastUid = uid;
		await moved();
	}
	return uids.length;
}

/**
 * Uploads waiting sent copies, then fetches mail added to each folder since the last run. New inbox mail goes through
 * intake; other folders are stored as they are filed. The first run only records where each folder ends, so existing
 * mail is not imported. A cursor moves after each message, so a failure repeats at most one.
 */
export async function pollImap(host: MailHost, config: ImapConfig): Promise<void> {
	const { session, uidValidity, uidNext } = await openImap(config);
	try {
		const state = await readState(host);
		const end = (folder: { uidValidity: number; uidNext: number }) => ({ uidValidity: folder.uidValidity, lastUid: Math.max(0, folder.uidNext - 1) });
		// A message handed to intake is stored later, so another folder holding it must not add a second one now.
		const delivered = new Set<string>();
		let left = RUN_LIMIT;

		if (state.uidValidity !== uidValidity) {
			Object.assign(state, end({ uidValidity, uidNext }));
			await saveState(host, state);
		} else {
			left -= await readNew(session, state as Cursor, BATCH, async (_uid, bytes) => {
				const headers = readHeaders(bytes);
				const id = messageIdOf(headers);
				if (id) delivered.add(id);
				await deliver(host, bytes, headers);
			}, () => saveState(host, state));
		}

		await uploadSentCopies(host, session);

		if (config.allFolders) {
			const cursors = (state.folders ??= {});
			for (const folder of await listFolders(session)) {
				if (folder.role === "inbox") continue;
				const opened = await examine(session, folder.path);
				let cursor = cursors[folder.path];
				if (!cursor || cursor.uidValidity !== opened.uidValidity) {
					cursor = cursors[folder.path] = !cursor && state.listed ? { uidValidity: opened.uidValidity, lastUid: 0 } : end(opened);
					await saveState(host, state);
				}
				if (left <= 0) continue;
				left -= await readNew(session, cursor, Math.min(BATCH, left), async (uid, bytes) => {
					const id = messageIdOf(readHeaders(bytes));
					if (id && delivered.has(id)) return;
					const flags = (await session.command(`UID FETCH ${uid} (FLAGS)`)).join(" ");
					await host.importMessage({ role: folder.role, folder: folder.name, raw: toArrayBuffer(bytes), read: /\\Seen\b/i.test(flags), starred: /\\Flagged\b/i.test(flags) });
				}, () => saveState(host, state));
			}
			state.listed = true;
			await saveState(host, state);
		}
		await session.write("A99 LOGOUT\r\n").catch(() => undefined);
	} finally {
		await session.close();
	}
}
