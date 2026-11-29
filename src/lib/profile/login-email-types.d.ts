import type { domains, mailboxes } from "@/db/schema";

export type LoginEmailChange = {
	current: string;
	next: string;
	/** Set when the login mailbox must be renamed to the new address. */
	rename: {
		mailbox: typeof mailboxes.$inferSelect;
		domainId: string;
		zoneId: string;
		receivingProvider: (typeof domains.$inferSelect)["receivingProvider"];
		/** The mailbox's own aliases for the new address, which the rename replaces. */
		replacedAliasIds: string[];
	} | null;
};

/** Why the login email has to stay as it is. */
export type LoginEmailBlock = "taken" | "not_ready" | "no_mailbox";

/** Both are null when the login email is already on the domain. */
export type LoginEmailLookup = { change: LoginEmailChange | null; blocked: LoginEmailBlock | null };
