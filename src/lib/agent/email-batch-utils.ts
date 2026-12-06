import { z } from "zod";
import type { AgentBatchEmail } from "./types";

export const MAX_BATCH_EMAILS = 50;
export const MAX_BATCH_BODY_CHARS = 10_000;
const emailAddress = z.string().email();

export function isBatchAddress(value: string): boolean {
	return emailAddress.safeParse(value).success;
}

/** Rows without one valid address, a subject and a body are left out and named. */
export function buildBatchItems(emails: { to: string; name?: string; subject: string; body: string }[], createId: () => string) {
	const items: AgentBatchEmail[] = [];
	const skipped: string[] = [];
	for (const email of emails) {
		const to = email.to.trim();
		const subject = email.subject.trim();
		const body = email.body.trim();
		if (!isBatchAddress(to) || !subject || !body) { skipped.push(to || "(no address)"); continue; }
		items.push({ id: createId(), name: email.name?.trim() ?? "", to, subject, body, status: "pending" });
	}
	return { items, skipped };
}
