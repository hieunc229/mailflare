/** Connection to an S3-compatible bucket: Backblaze B2 or AWS S3. The fields keep their B2 names. */
export type B2Config = {
	keyId: string;
	applicationKey: string;
	bucket: string;
	/** S3-compatible endpoint host without scheme, e.g. s3.us-west-004.backblazeb2.com. */
	endpoint: string;
	/** Signing region, the second label of the endpoint (us-west-004). */
	region: string;
};

export type StorageStatus = {
	/** `backblaze`, `s3`, `r2`, `files`, `vercel-blob`, or the id of a storage connector plugin. */
	provider: string;
	configured: boolean;
	bucket: string | null;
	endpoint: string | null;
};

export type B2HttpMetadata = { contentType?: string; contentDisposition?: string; cacheControl?: string };
