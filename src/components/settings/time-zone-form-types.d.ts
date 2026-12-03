export type TimeZoneFormProps = {
	/** Both undefined while the account is loading. */
	userId?: string;
	initialTimeZone?: string | null;
};

export type TimeZoneUpdateResponse = {
	timeZone?: string | null;
	error?: string;
};
