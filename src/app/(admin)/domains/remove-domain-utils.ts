import type { DomainDeletionMailbox, MailboxRemovalChoice } from "@/lib/domains/deletion-types";

/** A select value: a target domain id, "delete", or empty. Deleting is never preselected. */
export function defaultRemovalChoice(mailbox: DomainDeletionMailbox): string {
	return mailbox.targets[0]?.id ?? "";
}

export function toRemovalChoices(
	mailboxes: DomainDeletionMailbox[],
	valueOf: (mailbox: DomainDeletionMailbox) => string,
): Record<string, MailboxRemovalChoice> {
	return Object.fromEntries(mailboxes.map((mailbox) => {
		const value = valueOf(mailbox);
		return [mailbox.id, value === "delete" ? { action: "delete" as const } : { action: "move" as const, domainId: value }];
	}));
}
