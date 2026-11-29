export interface ComposeAttachmentPolicy {
	maxMb: number;
	/** Files above this use the R2 multipart upload instead of one form-data request. */
	multipartThresholdBytes: number;
	/** Larger raw files cannot fit a provider's encoded message budget and go as download cards. */
	mimeBudgetBytes: number;
}
