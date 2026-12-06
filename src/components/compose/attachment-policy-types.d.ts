export interface ComposeAttachmentPolicy {
	maxMb: number;
	/** Files above this use the R2 multipart upload instead of one form-data request. */
	multipartThresholdBytes: number;
	/** Encoded message size (MB) up to which files stay attached; the rest go as download cards. */
	directMb?: number;
	/** Larger raw files cannot fit a provider's encoded message budget and go as download cards. */
	mimeBudgetBytes: number;
}
