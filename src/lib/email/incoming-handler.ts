import type { IncomingMailAdapter } from "@mailflare/plugin-sdk/mail";
import { getAccountForwardingDestination, isForwardedMarkerValid, MAILFLARE_FORWARDED_HEADER } from "@/lib/email/account-forwarding";
import { EMAIL_APP_OFF_REASON, isEmailAppOn } from "@/lib/apps/mail-app";
import { forwardMessage, resolveIncomingMail } from "@/lib/email/incoming";
import { inboundAttachmentLimitReasonFromRaw } from "@/lib/email/inbound-attachments";
import { storeRawToR2, type InboundQueueMessage } from "@/lib/email/inbound";


/** Largest raw message the platform may hand over; larger mail is rejected so the sender can send a link instead. */
const MAX_RAW_BYTES = 25 * 1024 * 1024;

/**
 * Takes mail the platform delivers to the Worker while the connection is still open (Cloudflare Email Routing):
 * decides with the routing rules, rejects or forwards on the live message, and otherwise stores the raw mail and
 * queues it. It never parses mail inline. Reject and forward only exist on the live message, which is why this
 * runs there and not in the queue consumer.
 */
export async function handleIncomingMail(env: CloudflareEnv, message: IncomingMailAdapter): Promise<void> {
	try {
		// Email off: refuse once at the edge; nothing is stored or queued, so nothing retries.
		if (!(await isEmailAppOn(env))) {
			message.reject(EMAIL_APP_OFF_REASON);
			return;
		}
		if (message.rawSize > MAX_RAW_BYTES) {
			message.reject("Message rejected: raw email exceeds the 25 MiB receiving limit. Send a download link instead.");
			return;
		}
		// Domain routing rules are resolved here rather than in the queue because reject and
		// forward can only be actioned on the live message.
		const headerMap = message.headers;
		const alreadyForwarded = await isForwardedMarkerValid(env, headerMap[MAILFLARE_FORWARDED_HEADER.toLowerCase()], headerMap);
		const decision = await resolveIncomingMail(env, message.from, message.to, {
			subject: headerMap.subject ?? null,
			from: headerMap.from ?? null,
			alreadyForwarded,
			all: headerMap,
		});

		if (decision?.action === "reject") {
			message.reject(decision.rejectReason ?? "Message rejected by routing rule");
			return;
		}
		const raw = await message.raw();
		const attachmentLimitReason = await inboundAttachmentLimitReasonFromRaw(raw);
		if (attachmentLimitReason) {
			message.reject(attachmentLimitReason);
			return;
		}

		if (decision?.action === "forward" && decision.forwardTo) {
			const forwarded = await forwardMessage(env, message, decision.forwardTo);
			// A forward rule drops the message unless it was explicitly asked to keep a copy.
			// If the forward itself failed we still store it, so mail is never silently lost.
			if (forwarded && !decision.keepCopy) return;
		}

		// Report mail is never forwarded, by a rule or by the account's forwarding address.
		if (!alreadyForwarded && decision?.action !== "report") {
			const forwardingDestination = await getAccountForwardingDestination(env, message.to);
			if (forwardingDestination) {
				await forwardMessage(env, message, forwardingDestination);
			}
		}
		const rawR2Key = await storeRawToR2(env, message.from, message.to, raw);
		const payload: InboundQueueMessage = {
			from: message.from,
			to: message.to,
			rawR2Key,
			headers: headerMap,
		};
		await env.INBOUND_QUEUE.send(payload);
	} catch (err) {
		console.error("Inbound enqueue failed", err);
		// reject() bounces permanently; throwing is a temporary SMTP failure, so the sender retries.
		throw err;
	}
}
