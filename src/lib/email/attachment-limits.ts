import type { SendingProvider } from "./outbound-provider-types";

/** The Free and Pro Worker request body limit is 100 MB, which is also the largest file we accept. */
export const DEFAULT_OUTBOUND_ATTACHMENT_MAX_MB = 100;
/** Kept as the ceiling on every runtime: a larger request would not reach the Worker. */
const WORKERS_ATTACHMENT_CEILING_MB = 100;
const NODE_ATTACHMENT_CEILING_MB = 100;
/** Stored settings from before the 3 MB Cloudflare threshold was removed still carry this value. */
export const PREVIOUS_DEFAULT_OUTBOUND_ATTACHMENT_MAX_MB = 25;

/** Receiving stays on the old 25 MB limit; only the outgoing limit follows the administrator. */
export const INBOUND_ATTACHMENT_LIMIT_BYTES = 25_000_000;

/**
 * Files up to this size use one multipart/form-data request; larger ones upload in parts, which report progress and
 * avoid the form-body size cap some runtimes apply. Kept small so almost every attachment shows its progress.
 */
export const ATTACHMENT_MULTIPART_THRESHOLD_BYTES = 1024 * 1024;
/**
 * Size of each part of a chunked attachment upload. 8 MiB sits where object stores and browsers do best: well above
 * the 5 MiB minimum of R2, S3 and B2 (every part but the last must reach it), small enough that a failed part is cheap
 * to resend, that progress moves in fine steps and that a Worker or function never holds more than a few MiB, and
 * the 100 MB attachment cap needs at most 13 parts.
 */
export const ATTACHMENT_PART_BYTES = 8 * 1024 * 1024;
/** Encoded message size (MB) up to which files stay attached; the administrator can change it. 20 MB suits Outlook.com and iCloud as well as Gmail. */
export const DEFAULT_DIRECT_ATTACH_MB = 20;
/** The ceiling for that setting: Gmail's 25 MB, the tightest limit among the providers we send through. */
export const MAX_DIRECT_ATTACH_MB = 25;

/** A stored or submitted direct-attach budget forced into 1 to 25 MB; unusable values give the default. */
export function clampDirectAttachMb(value: number | null | undefined): number {
	if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_DIRECT_ATTACH_MB;
	return Math.min(Math.max(Math.trunc(value), 1), MAX_DIRECT_ATTACH_MB);
}

/** Roughly the largest raw file whose Base64 form fits that budget (a third is added by encoding); the composer hint and the preload gate use it. */
export function maxMimeAttachmentRawBytes(directMb: number = DEFAULT_DIRECT_ATTACH_MB): number {
	return Math.max(0, Math.floor((clampDirectAttachMb(directMb) * 1_000_000 * 3) / 4) - 64 * 1024);
}
/** Enough raw bytes to preload every file a provider might still attach before a queued send is claimed. */
export const MIME_LOAD_BUDGET_BYTES = 32 * 1024 * 1024;

/** The most an administrator can allow on this runtime. */
export function outboundAttachmentCeilingMb(nodeRuntime: boolean): number {
	return nodeRuntime ? NODE_ATTACHMENT_CEILING_MB : WORKERS_ATTACHMENT_CEILING_MB;
}

/** A stored or submitted limit forced into 1 to the runtime's ceiling; unusable values give the default. */
export function clampOutboundAttachmentMb(value: number | null | undefined, nodeRuntime: boolean): number {
	if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_OUTBOUND_ATTACHMENT_MAX_MB;
	return Math.min(Math.max(Math.trunc(value), 1), outboundAttachmentCeilingMb(nodeRuntime));
}

/** An old stored 25 was the previous default, not a deliberate choice; use the new default instead. */
export function resolveOutboundAttachmentMb(value: number | null | undefined, nodeRuntime: boolean): number {
	const stored = value === PREVIOUS_DEFAULT_OUTBOUND_ATTACHMENT_MAX_MB ? DEFAULT_OUTBOUND_ATTACHMENT_MAX_MB : value;
	return clampOutboundAttachmentMb(stored, nodeRuntime);
}

/** Cloudflare Email Sending caps the complete encoded message, attachments included, at 25 MiB. */
export const CLOUDFLARE_MESSAGE_LIMIT_BYTES = 25 * 1024 * 1024;
/** Gmail personal accounts refuse messages over 25 MB, the tighter of the two receiving budgets. */
export const GMAIL_ATTACHMENT_LIMIT_BYTES = 25 * 1_000_000;
/** Resend accepts up to 40 MB after Base64 encoding; Gmail's 25 MB is the binding limit above. */
export const RESEND_ENCODED_LIMIT_BYTES = 40 * 1_000_000;
export const MIME_SAFETY_MARGIN_BYTES = 256 * 1024;

/** An error message when the files break the administrator's limit (each file and all files together), else null. */
export function outgoingSizeError(sizes: number[], maxMb: number): string | null {
	const maxBytes = maxMb * 1_000_000;
	if (sizes.some((size) => size > maxBytes) || sizes.reduce((total, size) => total + size, 0) > maxBytes) {
		return `Attachments exceed the administrator's ${maxMb} MB outgoing limit`;
	}
	return null;
}

/**
 * Largest multipart/form-data body a send or upload may carry. Files above the attachment threshold
 * use the R2 multipart path instead, so this stays small enough for the 128 MB Worker isolate.
 */
const FORM_DATA_BODY_CEILING_BYTES = 30 * 1024 * 1024;
export function requestBodyLimit(maxMb: number): number {
	const encoded = Math.ceil((maxMb * 1_000_000 * 4) / 3) + 5 * 1024 * 1024;
	return Math.min(encoded, FORM_DATA_BODY_CEILING_BYTES);
}

/**
 * For each file, true when it must go as a Shared Files link instead of an attachment.
 * `baseBytes` is the size of the message without its files. The budget is the administrator's `directMb` of encoded
 * message (20 MB by default), never above the provider's own hard limit.
 *
 * Cloudflare: https://developers.cloudflare.com/email-service/platform/limits/ (25 MiB complete message).
 * Gmail: https://support.google.com/mail/answer/6584 (25 MB attachment limit).
 * Resend: https://resend.com/docs/dashboard/emails/attachments (40 MB after Base64 encoding).
 */
export function planAttachmentDelivery(provider: SendingProvider, sizes: number[], baseBytes: number, directMb: number = DEFAULT_DIRECT_ATTACH_MB): boolean[] {
	const providerLimit = provider === "cloudflare" ? CLOUDFLARE_MESSAGE_LIMIT_BYTES : Math.min(GMAIL_ATTACHMENT_LIMIT_BYTES, RESEND_ENCODED_LIMIT_BYTES);
	const limit = Math.min(clampDirectAttachMb(directMb) * 1_000_000, providerLimit) - MIME_SAFETY_MARGIN_BYTES;
	let used = baseBytes;
	return sizes.map((size) => {
		const encoded = Math.ceil(size / 3) * 4 + 2048;
		const direct = used + encoded <= limit;
		if (direct) used += encoded;
		return !direct;
	});
}
