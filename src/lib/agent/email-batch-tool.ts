import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { domains, mailboxes } from "@/db/schema";
import { getAuthorizedSenderAddress } from "@/lib/email/sender";
import { newId } from "@/lib/ids";
import { buildBatchItems, MAX_BATCH_BODY_CHARS, MAX_BATCH_EMAILS } from "./email-batch-utils";
import type { AgentEmailBatch, AgentToolContext } from "./types";

/** Throws unless the user may send from the selected mailbox. */
export async function getBatchSender(context: AgentToolContext) {
	const [mailbox] = await getDb(context.env).select({ localPart: mailboxes.localPart, hostname: domains.hostname }).from(mailboxes).innerJoin(domains, eq(mailboxes.domainId, domains.id)).where(eq(mailboxes.id, context.mailboxId)).limit(1);
	if (!mailbox) throw new Error("Mailbox not found");
	return getAuthorizedSenderAddress(context.env, { userId: context.user.id, mailboxId: context.mailboxId, from: `${mailbox.localPart}@${mailbox.hostname}` });
}

/** Chat only: it fills a table in the panel. Sending or saving happens when the user presses a button there. */
export function emailBatchTool(context: AgentToolContext) {
	return {
		description: `Show the user a table of emails to review: one row per recipient, each with its own subject and body, which they can read, edit, then send, save as drafts or cancel. Use this, not draft_email, when writing to several people. It never sends; only the user can, from the table. At most ${MAX_BATCH_EMAILS} per call.`,
		inputSchema: z.object({
			title: z.string().trim().max(200).optional().describe("A short heading for the table."),
			emails: z.array(z.object({
				to: z.string().max(320).describe("One email address."),
				name: z.string().max(200).optional().describe("The recipient's name."),
				subject: z.string().max(500),
				body: z.string().max(MAX_BATCH_BODY_CHARS).describe("The recipient-facing email body as ordinary prose. Do not use Markdown or HTML formatting."),
			})).min(1).max(MAX_BATCH_EMAILS),
		}),
		execute: async ({ title, emails }: { title?: string; emails: { to: string; name?: string; subject: string; body: string }[] }): Promise<AgentEmailBatch> => {
			const sender = await getBatchSender(context);
			const { items, skipped } = buildBatchItems(emails, () => newId("batch"));
			if (!items.length) throw new Error("None of the emails had a valid address, subject and body.");
			return {
				action: "propose_emails", status: "pending_approval", title: title || "Emails", from: sender.fromAddr, items, skipped,
				note: "The emails are shown to the user as a table to review, edit and accept. Nothing has been sent. Do not say they were sent.",
			};
		},
		// The model wrote the emails; it does not need them echoed back.
		toModelOutput: ({ output }: { output: AgentEmailBatch }) => ({ type: "json" as const, value: { proposed: output.items.length, skipped: output.skipped, note: output.note } }),
	};
}
