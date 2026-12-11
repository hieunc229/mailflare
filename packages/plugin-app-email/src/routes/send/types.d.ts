import type { AttachmentContent } from "@mailflare/plugin-sdk/host/lib/email/attachment-types";

export interface SendRequestPayload {
	attachments?: AttachmentContent[];
	from: string;
	html?: string;
	mailboxId?: string;
	subject: string;
	text?: string;
	to: string;
	cc?: string;
	bcc?: string;
	inReplyTo?: string;
	references?: string;
	threadId?: string;
	/** Draft whose stored attachments (e.g. forwarded files) should be sent along. */
	draftId?: string;
	scheduledAt?: string;
	/** Hold the send for the undo window so it can be cancelled. */
	undoSend?: boolean;
	/** Add a read-receipt pixel. */
	trackOpens?: boolean;
	/** Not yet validated. */
	pluginOptions?: unknown;
	/** Remind the sender after this many days without a reply. */
	followUpDays?: number;
}
