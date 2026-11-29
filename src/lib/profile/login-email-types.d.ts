import type { mailboxes } from "@/db/schema";

export type LoginEmailChange = {
	current: string;
	next: string;
	/** Set when the login mailbox must move to the new domain. */
	rehome: { mailbox: typeof mailboxes.$inferSelect; domainId: string } | null;
};
