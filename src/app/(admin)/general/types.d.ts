export interface GeneralSettings {
	outboundAttachmentMaxMb: number;
	outboundAttachmentCeilingMb: number;
	/** Encoded message size in MB up to which files stay attached (1 to 25, default 20). */
	outboundDirectAttachMb: number;
	/** Per-user Drive cap in GB; null when unlimited. */
	driveStorageLimitGb: number | null;
	/** CalDAV/CardDAV sync; off until an administrator turns it on. */
	davEnabled: boolean;
	/** The sentence above the Shared Files cards is sent with the message. */
	sharedFilesNoticeEnabled: boolean;
	/** The administrator's own sentence; null uses the translated default. */
	sharedFilesNoticeText: string | null;
	/** How long the download links stay valid, in days. */
	sharedFilesLinkDays: number;
	/** Fixed language for the notice; null follows the sender's language. */
	sharedFilesNoticeLocale: string | null;
	/** Attachment-like cards, or a plain list of links. */
	sharedFilesCardStyle: "card" | "links";
}
