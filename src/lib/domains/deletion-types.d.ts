/** What happens to one mailbox when its domain is removed. */
export type MailboxRemovalChoice = { action: "move"; domainId: string } | { action: "delete" };

export type DomainDeletionPlan = {
	/** Keyed by mailbox id. */
	mailboxes: Record<string, MailboxRemovalChoice>;
	/** Skip the MTA-STS checks, as confirmed by typing the host name. */
	force: boolean;
};

export type DomainDeletionMailbox = {
	id: string;
	address: string;
	/** The primary admin's primary mailbox: it can be moved, never deleted. */
	isPrimaryMailbox: boolean;
	/** The owner signs in with this address; a move takes the login email along. */
	isLoginAddress: boolean;
	/** Domains this mailbox can move to. */
	targets: { id: string; hostname: string }[];
};

export type DomainDeletionPreview = {
	mailboxes: DomainDeletionMailbox[];
	/** Aliases on this domain that belong to mailboxes elsewhere; they go with the domain. */
	removedAliases: string[];
};

/** The body of a domain DELETE request. */
export type DomainDeletionBody = { mailboxes?: unknown; force?: unknown; confirm?: unknown };

export type PendingDomainDeletion = {
	deleteAfter: string;
	/** Once true the removal can only be cancelled while it is stuck on `error`. */
	started: boolean;
	error: string | null;
};
