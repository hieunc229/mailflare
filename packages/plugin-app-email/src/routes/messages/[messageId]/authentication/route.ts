import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { domains, mailboxes, messages } from "@mailflare/plugin-sdk/host/db/schema";
import { getCurrentUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { getEmailAddress } from "@mailflare/plugin-sdk/host/lib/email/address";
import { isOthersDraft } from "@mailflare/plugin-sdk/host/lib/email/draft-access";
import { readCloudflareAuthentication, readSesAuthentication } from "@mailflare/plugin-sdk/host/lib/email/provider-trace";
import { getMailboxAccessLevel } from "@mailflare/plugin-sdk/host/lib/mailboxes/access";
import { isOffWorkers } from "@mailflare/plugin-sdk/host/lib/runtime";
import type { MessageAuthenticationResponse } from "@mailflare/plugin-sdk/host/lib/email/authentication-types";
import type { MessageAuthenticationRouteParams } from "./types";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

/** Authentication headers are in the leading header block, so a partial read is enough. */
const HEADER_SCAN_BYTES = 64 * 1024;

async function getHandler(request: Request, { params }: MessageAuthenticationRouteParams) {
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

	const { messageId } = await params;
	const db = getDb(env);
	const [message] = await db
		.select({
			mailboxId: messages.mailboxId,
			userId: messages.userId,
			status: messages.status,
			direction: messages.direction,
			privateDraft: messages.privateDraft,
			fromAddr: messages.fromAddr,
			rawR2Key: messages.rawR2Key,
		})
		.from(messages)
		.where(eq(messages.id, messageId))
		.limit(1);
	if (!message?.mailboxId || isOthersDraft(message, user.id)) return NextResponse.json({ error: "Not found" }, { status: 404 });

	const access = await getMailboxAccessLevel(db, user, message.mailboxId);
	if (!access?.canRead) return NextResponse.json({ error: "Not found" }, { status: 404 });

	const unavailable = (reason: Extract<MessageAuthenticationResponse, { available: false }>["reason"]) => {
		const response: MessageAuthenticationResponse = { available: false, reason };
		return NextResponse.json(response, { headers: { "Cache-Control": "private, no-store" } });
	};

	// Authentication results describe how a received message reached us; a sent
	// message has no equivalent provider trace.
	if (message.direction !== "inbound") return unavailable("outbound");
	if (!message.rawR2Key) return unavailable("not-retained");

	const object = await env.BUCKET.get(message.rawR2Key, { range: { offset: 0, length: HEADER_SCAN_BYTES } });
	if (!object) return unavailable("unavailable");
	const raw = await object.arrayBuffer();
	const fromAddress = getEmailAddress(message.fromAddr);
	// Imported mail and self-hosted SMTP keep whatever headers the sender wrote.
	const receivedByWorker = !isOffWorkers(env) && message.rawR2Key.startsWith("inbound/");
	// An SES trace counts only where SES (directly or through Resend) is what receives for the mailbox.
	const [domain] = await db.select({ receivingProvider: domains.receivingProvider }).from(mailboxes)
		.innerJoin(domains, eq(domains.id, mailboxes.domainId)).where(eq(mailboxes.id, message.mailboxId)).limit(1);
	const receivedBySes = message.rawR2Key.startsWith("inbound/") && (domain?.receivingProvider === "ses" || domain?.receivingProvider === "resend");
	const authentication = (receivedBySes ? readSesAuthentication(raw, fromAddress) : null)
		?? (receivedByWorker ? readCloudflareAuthentication(raw, fromAddress) : null);
	if (!authentication) return unavailable("untrusted");

	const response: MessageAuthenticationResponse = { available: true, ...authentication };
	return NextResponse.json(response, { headers: { "Cache-Control": "private, no-store" } });
}

export const GET = appGate("app-email", getHandler);
