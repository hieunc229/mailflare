import { and, eq, inArray } from "drizzle-orm";
import type { ConnectorProvider, MailHost } from "@mailflare/plugin-sdk/mail";
import { getDb } from "@/db";
import { domains, folders, mailboxes, messages } from "@/db/schema";
import { isEmailAppOn } from "@/lib/apps/mail-app";
import { getEmailAddressList } from "@/lib/email/address";
import { parseRawMime } from "@/lib/email/parse";
import { readHeaderMap } from "@/lib/email/provider-trace";
import { importMessagesToMailbox } from "@/lib/import/service";
import type { ImportDestination } from "@/lib/import/destination-types";
import { applyFolderLabel } from "@/lib/labels/service";
import { getMailboxDomainAddresses } from "@/lib/mailboxes/domain-addresses";
import { newId } from "@/lib/ids";

type Input = Parameters<MailHost["importMessage"]>[0];

const DESTINATIONS: Record<Input["role"], ImportDestination> = {
	inbox: { type: "system", section: "inbox" },
	sent: { type: "system", section: "sent" },
	drafts: { type: "system", section: "drafts" },
	spam: { type: "system", section: "spam" },
	trash: { type: "system", section: "trash" },
	archive: { type: "system", section: "archived" },
	// A folder the user made becomes a label; the message stays out of the inbox.
	custom: { type: "system", section: "archived" },
};

/** `MailHost.importMessage`: see the contract in the plugin SDK. */
export async function importProviderMessage(env: CloudflareEnv, provider: ConnectorProvider, input: Input): Promise<boolean> {
	if (!(await isEmailAppOn(env))) return false;
	const db = getDb(env);
	const parsed = await parseRawMime(input.raw);
	const headers = Object.fromEntries(Object.entries(readHeaderMap(input.raw)).map(([name, value]) => [name.toLowerCase(), value]));
	const addresses = (...names: string[]) => names.flatMap((name) => getEmailAddressList(headers[name] ?? "")).map((address) => address.toLowerCase());
	const from = addresses("from");
	const recipients = addresses("x-original-to", "delivered-to", "to", "cc", "bcc");

	const owned = await db
		.select({ id: mailboxes.id, ownerId: mailboxes.userId, domainId: mailboxes.domainId, localPart: mailboxes.localPart, useAllDomains: mailboxes.useAllDomains })
		.from(mailboxes)
		.innerJoin(domains, eq(mailboxes.domainId, domains.id))
		.where(eq(domains.receivingProvider, provider as "imap"));
	const byAddress = new Map<string, (typeof owned)[number]>();
	for (const mailbox of owned) {
		for (const address of await getMailboxDomainAddresses(db, mailbox)) byAddress.set(address, mailbox);
	}
	const sent = input.role === "sent" || input.role === "drafts";
	const ownSender = from.find((address) => byAddress.has(address));
	const match = sent ? ownSender : recipients.find((address) => byAddress.has(address)) ?? ownSender;
	const mailbox = match ? byAddress.get(match) : owned.length === 1 ? owned[0] : undefined;
	if (!mailbox) return false;

	// A copy of mail Mailflare sent is already here; outbound rows may hold the Message-ID without its angle brackets.
	const bare = parsed.messageId?.replace(/^<|>$/g, "");
	if (bare) {
		const [existing] = await db.select({ id: messages.id }).from(messages)
			.where(and(eq(messages.mailboxId, mailbox.id), inArray(messages.providerMessageId, [bare, `<${bare}>`])))
			.limit(1);
		if (existing) {
			// The same message filed in a second folder (a Gmail label) still gets that folder's label.
			if (input.role === "custom") await labelImported(env, mailbox, input.folder, parsed.messageId);
			return false;
		}
	}

	// Mail the mailbox sent, filed away in a custom folder, spam or trash, still reads as sent by it.
	const destination = !sent && ownSender && match === ownSender && input.role === "archive" ? DESTINATIONS.sent : DESTINATIONS[input.role];
	const result = await importMessagesToMailbox(env, {
		userId: mailbox.ownerId,
		mailboxId: mailbox.id,
		destination,
		messages: [{ filename: `${input.folder}.eml`, raw: input.raw, read: input.read, starred: input.starred }],
	});
	if (result.errors.length) console.warn(`Importing from ${input.folder} failed`, result.errors.join("; "));
	if (!result.imported) return false;

	if (input.role === "custom") await labelImported(env, mailbox, input.folder, parsed.messageId);
	return true;
}

async function labelImported(env: CloudflareEnv, mailbox: { id: string; ownerId: string }, name: string, providerMessageId: string | null): Promise<void> {
	if (!providerMessageId) return;
	const db = getDb(env);
	const label = name.slice(0, 80);
	const where = and(eq(folders.mailboxId, mailbox.id), eq(folders.name, label));
	let [folder] = await db.select({ id: folders.id }).from(folders).where(where).limit(1);
	if (!folder) {
		await db.insert(folders).values({ id: newId("fld"), userId: mailbox.ownerId, mailboxId: mailbox.id, name: label }).onConflictDoNothing();
		[folder] = await db.select({ id: folders.id }).from(folders).where(where).limit(1);
	}
	const [message] = await db.select({ id: messages.id, threadId: messages.threadId }).from(messages)
		.where(and(eq(messages.mailboxId, mailbox.id), eq(messages.providerMessageId, providerMessageId)))
		.limit(1);
	if (folder && message) await applyFolderLabel(db, mailbox.id, message.threadId || message.id, folder.id);
}
