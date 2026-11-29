export interface AttachmentContent {
	content?: ArrayBuffer;
	/** Size in bytes, set when content is loaded lazily from object storage. */
	size?: number;
	/** Source object for a draft attachment whose content is copied at send time without buffering. */
	r2Key?: string;
	storageId?: string;
	contentId?: string | null;
	disposition?: "attachment" | "inline";
	filename: string;
	type: string;
}

export interface AttachmentMetadata {
	contentId: string | null;
	disposition: "attachment" | "inline";
	filename: string;
	id: string;
	messageId: string;
	size: number;
	type: string;
}

export interface StoredAttachment extends AttachmentMetadata {
	r2Key: string;
}
