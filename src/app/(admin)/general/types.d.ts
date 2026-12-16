export interface GeneralSettings {
	outboundAttachmentMaxMb: number;
	outboundAttachmentCeilingMb: number;
	/** Encoded message size in MB up to which files stay attached (1 to 25, default 20). */
	outboundDirectAttachMb: number;
	/** Per-user Drive cap in GB; null when unlimited. */
	driveStorageLimitGb: number | null;
	/** CalDAV calendar sync; off until an administrator turns it on. */
	davEnabled: boolean;
	/** CardDAV contacts sync; off until an administrator turns it on. */
	davContactsEnabled: boolean;
	/** The sentence above the Shared Files cards is sent with the message. */
	sharedFilesNoticeEnabled: boolean;
	/** The administrator's own sentence; null uses the translated default. */
	sharedFilesNoticeText: string | null;
	/** How long the download links stay valid, in days; 0 means they never expire. */
	sharedFilesLinkDays: number;
	/** Fixed language for the notice; null follows the sender's language. */
	sharedFilesNoticeLocale: string | null;
	/** Attachment-like cards, or a plain list of links. */
	sharedFilesCardStyle: "card" | "links";
	/** Outside addresses users may send from (Settings > Inbox > Send as). */
	sendAs: { enabled: boolean };
	/** Written only: the read side is `sendAs`. */
	sendAsEnabled?: boolean;
}

export type UnitInputProps = Omit<React.ComponentProps<"input">, "type"> & {
	/** Shown over the right edge of the box, such as "MB" or "days". */
	unit: string;
	/** When set, a warning icon with this text on hover appears next to the unit. */
	warning?: string;
};
