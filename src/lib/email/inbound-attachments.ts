import { MAX_ATTACHMENT_COUNT } from "@/lib/email/attachments";
import { INBOUND_ATTACHMENT_LIMIT_BYTES } from "@/lib/email/attachment-limits";
import { MimeLimitError, parseRawMime } from "@/lib/email/parse";
import type { AttachmentContent } from "@/lib/email/attachment-types";

export function inboundAttachmentLimitReason(attachments: AttachmentContent[]): string | null {
	if (attachments.length > MAX_ATTACHMENT_COUNT) {
		return `Message rejected: more than ${MAX_ATTACHMENT_COUNT} attachments. Send fewer files or a download link.`;
	}
	let totalSize = 0;
	for (const attachment of attachments) {
		const size = attachment.content?.byteLength ?? 0;
		if (size > INBOUND_ATTACHMENT_LIMIT_BYTES) {
			return "Message rejected: an attachment exceeds 25 MB. Send a download link instead.";
		}
		totalSize += size;
		if (totalSize > INBOUND_ATTACHMENT_LIMIT_BYTES) {
			return "Message rejected: attachments exceed 25 MB in total. Send a download link instead.";
		}
	}
	return null;
}

export async function inboundAttachmentLimitReasonFromRaw(raw: ArrayBuffer): Promise<string | null> {
	try {
		const parsed = await parseRawMime(raw);
		return inboundAttachmentLimitReason(parsed.attachments);
	} catch (error) {
		if (error instanceof MimeLimitError) return error.message;
		// Anything else (a memory or runtime fault) says nothing about the message. Callers treat a throw as a
		// temporary failure, so the sender or provider retries instead of getting a permanent bounce.
		console.warn("Inbound MIME parse failed", error);
		throw error;
	}
}
