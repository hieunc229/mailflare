import { eq, inArray, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { domains, mailboxes, messages } from "@mailflare/plugin-sdk/host/db/schema";
import { getCurrentUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { isOthersDraft } from "@mailflare/plugin-sdk/host/lib/email/draft-access";
import { getEmailAddress } from "@mailflare/plugin-sdk/host/lib/email/address";
import { getOutboundProviderConfig, sendThroughProvider } from "@mailflare/plugin-sdk/host/lib/email/outbound-provider";
import { extractUnsubscribeLinkFromBody, getUnsubscribeUrlFromRawR2Key, parseMailtoUnsubscribe } from "@mailflare/plugin-sdk/host/lib/email/unsubscribe";
import { recordUnsubscribed } from "@mailflare/plugin-sdk/host/lib/promotions/subscriptions";
import { toSenderAddress } from "@mailflare/plugin-sdk/host/lib/promotions/classify-utils";
import { createAuditLog } from "@mailflare/plugin-sdk/host/lib/mailboxes/audit";
import { getMailboxAccessLevel } from "@mailflare/plugin-sdk/host/lib/mailboxes/access";
import type { MailtoUnsubscribeTarget, UnsubscribePayload, UnsubscribeRouteParams } from "@mailflare/plugin-sdk/host/app/api/messages/[messageId]/unsubscribe/types";
import { allowUnsubscribeRequest, postOneClickUnsubscribe, senderTrashCondition } from "./utils";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

const TRASH_SWEEP_LIMIT = 5_000;
/** Ids per UPDATE, under D1's 100 bound parameters per statement. */
const TRASH_UPDATE_BATCH = 90;

/**
 * Sends the mailto: unsubscribe straight through the outbound provider so it
 * leaves from the mailbox that received the list mail but never lands in Sent
 * (or contacts). Returns false when the mailbox cannot send, so the caller can
 * hand the mailto back to the client instead.
 */
async function sendUnsubscribeEmail(env: CloudflareEnv, mailboxId: string, target: MailtoUnsubscribeTarget): Promise<boolean> {
	const db = getDb(env);
	const [mailbox] = await db
		.select({ localPart: mailboxes.localPart, hostname: domains.hostname })
		.from(mailboxes)
		.innerJoin(domains, eq(mailboxes.domainId, domains.id))
		.where(eq(mailboxes.id, mailboxId))
		.limit(1);
	if (!mailbox) return false;
	try {
		const from = `${mailbox.localPart}@${mailbox.hostname}`;
		const provider = await getOutboundProviderConfig(env, from);
		await sendThroughProvider(env, provider, { from, to: [target.to], subject: target.subject, text: target.text });
		return true;
	} catch {
		return false;
	}
}

/**
 * Acts on the message's own List-Unsubscribe data, re-derived from the stored
 * raw MIME — never a client-supplied URL. One-click (RFC 8058) posts server-side
 * only when a DKIM signature covers the header, the URL is a public https host
 * and redirects are left unfollowed; a bare https link comes back for the
 * client to open, a mailto is sent through the outbound pipeline, and a
 * body-found link is only ever returned as "link". With action
 * "unsubscribe_and_trash" the sender's past mail moves to Trash as well
 * (starred and filed mail kept; requires manage access).
 */
async function postHandler(request: Request, { params }: UnsubscribeRouteParams) {
	const { messageId } = await params;
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
	if (!allowUnsubscribeRequest(user.id)) {
		return NextResponse.json({ error: "Too many unsubscribe attempts" }, { status: 429 });
	}

	const payload = (await request.json().catch(() => ({}))) as UnsubscribePayload;
	const andTrash = payload.action === "unsubscribe_and_trash";
	const previewOnly = payload.previewOnly === true;

	const db = getDb(env);
	const [message] = await db
		.select({
			id: messages.id,
			mailboxId: messages.mailboxId,
			rawR2Key: messages.rawR2Key,
			htmlBody: messages.htmlBody,
			textBody: messages.textBody,
			fromAddr: messages.fromAddr,
			status: messages.status,
			userId: messages.userId,
			privateDraft: messages.privateDraft,
		})
		.from(messages)
		.where(eq(messages.id, messageId))
		.limit(1);
	if (!message?.mailboxId || isOthersDraft(message, user.id)) return NextResponse.json({ error: "Message not found" }, { status: 404 });

	const access = await getMailboxAccessLevel(db, user, message.mailboxId);
	if (!access?.canRead) return NextResponse.json({ error: "Message not found" }, { status: 404 });
	if ((andTrash || previewOnly) && !access.canManage) {
		return NextResponse.json({ error: "Message not found" }, { status: 404 });
	}
	// Unsubscribing confirms the address is live; spam gets blocked/reported, never unsubscribed.
	if (message.status === "spam") {
		return NextResponse.json({ error: "This message can't be unsubscribed" }, { status: 409 });
	}

	const senderAddress = getEmailAddress(message.fromAddr).trim().toLowerCase();
	let trashedCount: number | undefined;
	if ((andTrash || previewOnly) && senderAddress) {
		const where = senderTrashCondition(message.mailboxId, senderAddress);
		const [row] = await db.select({ count: sql<number>`count(*)` }).from(messages).where(where);
		const count = Math.min(Number(row?.count ?? 0), TRASH_SWEEP_LIMIT);
		if (previewOnly) return NextResponse.json({ ok: true, preview: { sender: senderAddress, count } });

		await createAuditLog(env, {
			actorUserId: user.id,
			mailboxId: message.mailboxId,
			action: "email.unsubscribe_and_trash",
			metadata: { sender: senderAddress, count },
		});
		// Move at most the previewed number of messages, not every match.
		const ids = (await db.select({ id: messages.id }).from(messages).where(where).orderBy(messages.id).limit(TRASH_SWEEP_LIMIT)).map((row) => row.id);
		for (let index = 0; index < ids.length; index += TRASH_UPDATE_BATCH) {
			await db.update(messages).set({ status: "trash" }).where(inArray(messages.id, ids.slice(index, index + TRASH_UPDATE_BATCH)));
		}
		trashedCount = ids.length;
	}

	// Subscriptions shows "Unsubscribed on ..." from this. Only a completed one-click or mailto counts, and it never fails the request.
	const rememberUnsubscribe = async () => {
		const sender = toSenderAddress(message.fromAddr);
		if (sender && message.mailboxId) await recordUnsubscribed(db, { mailboxId: message.mailboxId, senderAddress: sender, userId: user.id });
	};

	const candidate = await getUnsubscribeUrlFromRawR2Key(env, message.rawR2Key);
	const url = candidate?.url ?? null;

	// Gmail's order: RFC 8058 one-click POST, then an unsubscribe email, then
	// the sender's page for the person to finish.
	if (url?.startsWith("https://") && candidate?.oneClick && candidate.dkimCoversUnsubscribe && (await postOneClickUnsubscribe(url))) {
		await rememberUnsubscribe();
		return NextResponse.json({ ok: true, method: "one-click", trashedCount });
	}

	const mailtoUrl = candidate?.mailto ?? null;
	if (mailtoUrl) {
		const target = parseMailtoUnsubscribe(mailtoUrl);
		const canSend = access.canSendAs || access.canSendOnBehalf || access.canManage;
		if (target && canSend && (await sendUnsubscribeEmail(env, message.mailboxId, target))) {
			await rememberUnsubscribe();
			return NextResponse.json({ ok: true, method: "mailto", trashedCount });
		}
	}

	if (url) return NextResponse.json({ ok: true, method: "link", url, trashedCount });

	const bodyLink = extractUnsubscribeLinkFromBody(message.htmlBody, message.textBody);
	if (bodyLink) return NextResponse.json({ ok: true, method: "link", url: bodyLink, trashedCount });
	return NextResponse.json({ error: "This message does not offer a way to unsubscribe" }, { status: 404 });
}

export const POST = appGate("app-email", postHandler);
