import { and, eq } from "drizzle-orm";
import type { z } from "zod";
import { resolveRuleTarget } from "@/app/api/routing-rules/utils";
import { textToHtml } from "@/components/compose/rich-text-utils";
import { getDb } from "@/db";
import { folders, messages, routingRules } from "@/db/schema";
import { buildSnippet } from "@/lib/email/parse";
import { getMessageFollowUp, setFollowUp, updateFollowUp } from "@/lib/follow-ups/service";
import { newId } from "@/lib/ids";
import { applyMessageActionForUser } from "@/lib/messages/actions/service";
import type { MessageActionInput } from "@/lib/messages/actions/types";
import { addConversationNote, conversationForUser } from "@/lib/notes/service";
import { routingRuleSchema } from "@/lib/validators";
import { changeToolSchemas } from "./change-schema";
import { formatAgentDraftBody } from "./draft-format";
import { mailboxSender, ownMessage, publicMessage, requireAccess } from "./tools";
import type { AgentChangeToolName, AgentToolContext } from "./types";

export const CHANGE_TOOL_NAMES = Object.keys(changeToolSchemas) as AgentChangeToolName[];

const descriptions: Record<AgentChangeToolName, string> = {
	star_emails: "Star or unstar up to 20 emails.",
	snooze_emails: "Snooze up to 20 received inbox emails until a time, or end their snooze.",
	move_to_folder: "Move up to 20 received emails into a custom folder.",
	set_follow_up: "Set or remove a reminder on a sent email that fires if nobody replies.",
	create_inbox_rule: "Create a rule that files future mail of this mailbox into a folder, spam or trash. It cannot forward or reject.",
	unsubscribe_sender: "Unsubscribe from the mailing list that sent an email, using the list's own unsubscribe details.",
	save_template: "Save a new email template the user can reuse in the composer.",
	add_note: "Add a note to an email's conversation. Everyone who can read the mailbox sees it.",
};

type Input<Name extends AgentChangeToolName> = z.infer<(typeof changeToolSchemas)[Name]>;

async function loadEmails(context: AgentToolContext, ids: string[]) {
	return Promise.all([...new Set(ids)].map((emailId) => ownMessage(context, emailId)));
}

async function folderName(context: AgentToolContext, folderId: string) {
	const [folder] = await getDb(context.env).select({ name: folders.name }).from(folders).where(and(eq(folders.id, folderId), eq(folders.mailboxId, context.mailboxId))).limit(1);
	if (!folder) throw new Error("Folder not found. Use an id from list_folders.");
	return folder.name;
}

/** Checks a request and describes it for the user, without changing anything. */
async function preview(context: AgentToolContext, name: AgentChangeToolName, input: unknown): Promise<{ changes: Record<string, unknown>; emails?: (typeof messages.$inferSelect)[] }> {
	if (name === "star_emails") {
		const { emailIds, starred } = input as Input<"star_emails">;
		await requireAccess(context, true);
		return { changes: { starred }, emails: await loadEmails(context, emailIds) };
	}
	if (name === "snooze_emails") {
		const { emailIds, until } = input as Input<"snooze_emails">;
		await requireAccess(context, false, true);
		if (until !== null && !(Date.parse(until) > Date.now())) throw new Error("Choose a future snooze time");
		const emails = await loadEmails(context, emailIds);
		if (emails.some((email) => email.direction !== "inbound" || email.status !== "received")) throw new Error("Only received inbox emails can be snoozed");
		return { changes: { until }, emails };
	}
	if (name === "move_to_folder") {
		const { emailIds, folderId } = input as Input<"move_to_folder">;
		await requireAccess(context, false, true);
		const emails = await loadEmails(context, emailIds);
		if (emails.some((email) => email.direction !== "inbound")) throw new Error("Only received emails can be moved to a folder");
		return { changes: { folder: await folderName(context, folderId) }, emails };
	}
	if (name === "set_follow_up") {
		const { emailId, days } = input as Input<"set_follow_up">;
		const email = await ownMessage(context, emailId);
		if (email.direction !== "outbound" || email.status === "draft") throw new Error("Only sent emails can have a reminder");
		return { changes: { days }, emails: [email] };
	}
	if (name === "create_inbox_rule") {
		const { destination, ...rule } = input as Input<"create_inbox_rule">;
		await requireAccess(context, false, true);
		if (destination !== "spam" && destination !== "trash" && !destination.startsWith("folder:")) throw new Error('The destination must be "spam", "trash" or "folder:<id>"');
		return { changes: { ...rule, destination: destination.startsWith("folder:") ? await folderName(context, destination.slice("folder:".length)) : destination } };
	}
	if (name === "unsubscribe_sender") {
		const email = await ownMessage(context, (input as Input<"unsubscribe_sender">).emailId);
		if (email.direction !== "inbound" || email.status === "spam") throw new Error("This email cannot be unsubscribed from");
		return { changes: { sender: email.fromAddr }, emails: [email] };
	}
	if (name === "save_template") {
		await requireAccess(context, true);
		return { changes: input as Input<"save_template"> };
	}
	const { emailId, text } = input as Input<"add_note">;
	return { changes: { note: text }, emails: [await ownMessage(context, emailId)] };
}

async function runMessageAction(context: AgentToolContext, emailIds: string[], change: Omit<MessageActionInput, "messageIds">) {
	const result = await applyMessageActionForUser(context.env, context.user, { ...change, messageIds: emailIds });
	if (result.skipped.length) throw new Error(`${result.skipped.length} of ${emailIds.length} emails could not be changed`);
}

/** Applies an approved proposal. Every permission is checked again, since time has passed. */
export async function applyChange(context: AgentToolContext, name: AgentChangeToolName, rawInput: unknown): Promise<void> {
	const input = changeToolSchemas[name].parse(rawInput) as unknown;
	await preview(context, name, input);
	const db = getDb(context.env);
	if (name === "star_emails") {
		const { emailIds, starred } = input as Input<"star_emails">;
		return runMessageAction(context, emailIds, { action: starred ? "star" : "unstar" });
	}
	if (name === "snooze_emails") {
		const { emailIds, until } = input as Input<"snooze_emails">;
		return runMessageAction(context, emailIds, until === null ? { action: "unsnooze" } : { action: "snooze", snoozedUntil: until });
	}
	if (name === "move_to_folder") {
		const { emailIds, folderId } = input as Input<"move_to_folder">;
		return runMessageAction(context, emailIds, { action: "folder", folderId });
	}
	if (name === "set_follow_up") {
		const { emailId, days } = input as Input<"set_follow_up">;
		if (days !== null) { await setFollowUp(context.env, { messageId: emailId, userId: context.user.id, days }); return; }
		const current = await getMessageFollowUp(context.env, context.user.id, emailId);
		if (current) await updateFollowUp(context.env, context.user.id, current.id, { action: "dismiss" });
		return;
	}
	if (name === "create_inbox_rule") {
		const rule = routingRuleSchema.parse({ ...(input as Input<"create_inbox_rule">), mailboxId: context.mailboxId });
		const { mailbox } = await requireAccess(context, false, true);
		const target = await resolveRuleTarget(db, mailbox.id, rule);
		if ("error" in target) throw new Error(target.error);
		await db.insert(routingRules).values({
			id: newId("rule"), userId: context.user.id, domainId: mailbox.domainId, scope: "mailbox",
			pattern: rule.matchValue.slice(0, 200), matchField: rule.matchField, matchOperator: rule.matchOperator, matchValue: rule.matchValue,
			action: target.action, mailboxId: mailbox.id, folderId: target.folderId, forwardTo: null, keepCopy: false, priority: 0,
		});
		return;
	}
	if (name === "save_template") {
		const { title, body } = input as Input<"save_template">;
		const sender = await mailboxSender(context);
		const { text, html } = formatAgentDraftBody(body);
		// The same shape the templates route stores: private to its author, even in a shared mailbox.
		await db.insert(messages).values({
			id: newId("msg"), userId: context.user.id, mailboxId: sender.mailboxId, direction: "outbound", fromAddr: sender.fromAddr, toAddr: "",
			subject: title, snippet: buildSnippet(text, html), textBody: text, htmlBody: html, status: "template", privateDraft: true, read: true,
		});
		return;
	}
	if (name === "add_note") {
		const { emailId, text } = input as Input<"add_note">;
		const conversation = await conversationForUser(db, context.user, emailId);
		if (!conversation) throw new Error("Email not found");
		await addConversationNote(db, conversation, context.user.id, { html: textToHtml(text) });
		return;
	}
	// Unsubscribing runs in the browser through the unsubscribe route; there is nothing to do here.
}

/** Chat only. Each call is a proposal: nothing changes until the user approves it in the panel. */
export function changeTools(context: AgentToolContext) {
	return Object.fromEntries(CHANGE_TOOL_NAMES.map((name) => [name, {
		description: `${descriptions[name]} The change is only proposed and applies after the user approves it.`,
		inputSchema: changeToolSchemas[name],
		execute: async (input: unknown) => {
			const parsed = changeToolSchemas[name].parse(input) as unknown;
			const { changes, emails } = await preview(context, name, parsed);
			return { action: name, status: "pending_approval", input: parsed, changes, ...(emails ? { emails: emails.map(publicMessage) } : {}) };
		},
	}]));
}
