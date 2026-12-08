import type { AttachmentContent } from "./attachment-types";
import { CLOUDFLARE_MESSAGE_LIMIT_BYTES, MIME_SAFETY_MARGIN_BYTES, planAttachmentDelivery } from "./attachment-limits";
import type { SendingProvider } from "./outbound-provider-types";
import { getOrCreateSharedAttachmentUrl } from "./shared-attachments";
import { getDirectAttachMb, getSharedFilesSettings } from "./attachment-policy";
import { sharedFileNotice } from "./shared-file-notice";
import type { SharedFileLink } from "./shared-file-notice";
import { createTranslator, defaultTranslator, loadMessages, resolveLocale } from "@/lib/i18n/utils";
import type { Translator } from "@/lib/i18n/utils";

/** The sender's catalog through the static assets binding; English when it is unset or cannot be read. */
async function senderTranslator(env: CloudflareEnv, value: string | undefined): Promise<Translator> {
	const locale = resolveLocale(value);
	try {
		return createTranslator(locale, await loadMessages(locale, (path) => env.ASSETS.fetch(new URL(path, "https://mailflare.local"))));
	} catch {
		return defaultTranslator;
	}
}

/**
 * Files the provider cannot carry in the message go out as Shared Files download cards (filename and size kept)
 * instead of failing the send. Cloudflare has a 25 MiB complete-message cap; for other providers see
 * `planAttachmentDelivery`.
 */
export async function prepareOutboundAttachments(
	env: CloudflareEnv,
	provider: SendingProvider,
	attachments: AttachmentContent[],
	message: { subject: string; html?: string; text?: string; headers: Record<string, string>; publicOrigin?: string; locale?: string },
): Promise<{ attachments: AttachmentContent[]; html?: string; text?: string }> {
	const encoder = new TextEncoder();
	const baseSize = encoder.encode(message.subject + (message.html ?? "") + (message.text ?? "") + JSON.stringify(message.headers)).byteLength + 8192;
	const sizes = attachments.map((attachment) => attachment.content?.byteLength ?? attachment.size ?? 0);
	const shared = await getSharedFilesSettings(env);
	const plan = planAttachmentDelivery(provider, sizes, baseSize, await getDirectAttachMb(env));
	const direct: AttachmentContent[] = [];
	const linked: SharedFileLink[] = [];
	let estimatedSize = baseSize;
	for (const [index, attachment] of attachments.entries()) {
		const size = sizes[index];
		// A file whose content could not be preloaded becomes a link instead, so delivery never fails
		// after a queued send has been claimed.
		if (!plan[index] && attachment.content) {
			direct.push(attachment);
			estimatedSize += Math.ceil(size / 3) * 4 + 2048;
			continue;
		}
		if (!attachment.storageId) throw new Error("Large attachment was not stored in object storage");
		linked.push({ filename: attachment.filename, size, url: await getOrCreateSharedAttachmentUrl(env, attachment.storageId, message.publicOrigin, shared.sharedFilesLinkDays) });
	}
	const cloudflare = provider === "cloudflare";
	if (!linked.length) {
		if (cloudflare && estimatedSize > CLOUDFLARE_MESSAGE_LIMIT_BYTES - MIME_SAFETY_MARGIN_BYTES) throw new Error("Message exceeds Cloudflare's 25 MiB email size limit");
		return { attachments: direct, html: message.html, text: message.text };
	}
	// The administrator's fixed language wins; otherwise the sender's own.
	const translator = await senderTranslator(env, shared.sharedFilesNoticeLocale ?? message.locale);
	const notice = sharedFileNotice(linked, shared.sharedFilesLinkDays, translator, {
		enabled: shared.sharedFilesNoticeEnabled,
		text: shared.sharedFilesNoticeText,
		style: shared.sharedFilesCardStyle,
	});
	const text = notice.textBlock(message.text);
	const html = `${message.html ?? ""}${notice.htmlBlock}`;
	if (cloudflare && estimatedSize + encoder.encode(notice.text + notice.html).byteLength + 4096 > CLOUDFLARE_MESSAGE_LIMIT_BYTES - MIME_SAFETY_MARGIN_BYTES) {
		throw new Error("Message exceeds Cloudflare's 25 MiB email size limit even with download cards");
	}
	return { attachments: direct, html, text };
}
