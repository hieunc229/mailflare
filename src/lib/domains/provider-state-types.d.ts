export type ProviderStateKind =
	| "resend-status"
	| "ses-identity"
	| "resend-receiving-presence"
	| "ses-receiving-presence"
	| "resend-sending-view"
	| "ses-sending-view"
	| "resend-receiving-view"
	| "ses-receiving-view"
	| "smtp-sending-view"
	| "imap-receiving-view"
	| "aws-report"
	/** A connector plugin's own check, `<provider>-sending-check` or `<provider>-receiving-check`. */
	| `${string}-${"sending" | "receiving"}-check`
	| `${string}-receiving-view`;

export type ProviderStateOptions = { recheck?: boolean };

export type SavedProviderStates = Partial<Record<ProviderStateKind, unknown>>;
