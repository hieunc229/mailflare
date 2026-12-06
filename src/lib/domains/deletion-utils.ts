import type { DomainDeletionPlan, MailboxRemovalChoice } from "./deletion-types";

export const DOMAIN_DELETION_DELAY_DAYS = 7;

export function getDomainDeletionDate(now: Date): Date {
	return new Date(now.getTime() + DOMAIN_DELETION_DELAY_DAYS * 24 * 60 * 60 * 1000);
}

/** The choices in a request body or a stored plan; anything unrecognised is dropped. */
export function parseMailboxChoices(value: unknown): Record<string, MailboxRemovalChoice> {
	const choices: Record<string, MailboxRemovalChoice> = {};
	if (!value || typeof value !== "object") return choices;
	for (const [mailboxId, raw] of Object.entries(value as Record<string, unknown>)) {
		const choice = raw as { action?: unknown; domainId?: unknown } | null;
		if (choice?.action === "delete") choices[mailboxId] = { action: "delete" };
		else if (choice?.action === "move" && typeof choice.domainId === "string") choices[mailboxId] = { action: "move", domainId: choice.domainId };
	}
	return choices;
}

export function parseDeletionPlan(text: string): DomainDeletionPlan {
	const raw = JSON.parse(text) as { mailboxes?: unknown; force?: unknown };
	return { mailboxes: parseMailboxChoices(raw.mailboxes), force: raw.force === true };
}
