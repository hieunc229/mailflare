import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { agentChatMessages, agentConversations } from "@/db/schema";
import { sendEmail } from "@/lib/email/send";
import type { SessionUser } from "@/lib/auth/types";
import { unfamiliarRecipients } from "./approvals/utils";
import { formatAgentDraftBody } from "./draft-format";
import { getBatchSender } from "./email-batch-tool";
import { createDraft } from "./tools";
import type { AgentBatchEmail, AgentBatchRequest, AgentBatchResponse, AgentEmailBatch } from "./types";

async function loadBatch(env: CloudflareEnv, userId: string, toolMessageId: string) {
	const [row] = await getDb(env).select({ content: agentChatMessages.content, mailboxId: agentConversations.mailboxId }).from(agentChatMessages)
		.innerJoin(agentConversations, eq(agentChatMessages.conversationId, agentConversations.id))
		.where(and(eq(agentChatMessages.id, toolMessageId), eq(agentChatMessages.role, "tool"), eq(agentChatMessages.toolName, "propose_emails"), eq(agentConversations.userId, userId))).limit(1);
	if (!row) throw new Error("Emails not found");
	return { content: row.content, mailboxId: row.mailboxId, batch: JSON.parse(row.content) as AgentEmailBatch };
}

/** Replaces the stored batch only if nothing else changed it since it was read, so a row is never sent twice. */
async function saveBatch(env: CloudflareEnv, toolMessageId: string, previous: string, batch: AgentEmailBatch) {
	const content = JSON.stringify(batch);
	const saved = await getDb(env).update(agentChatMessages).set({ content }).where(and(eq(agentChatMessages.id, toolMessageId), eq(agentChatMessages.content, previous))).returning({ id: agentChatMessages.id });
	if (!saved.length) throw new Error("These emails are already being processed");
	return content;
}

function withItem(batch: AgentEmailBatch, item: AgentBatchEmail): AgentEmailBatch {
	return { ...batch, items: batch.items.map((current) => current.id === item.id ? item : current) };
}

/** Records a delivery's result, keeping anything another tab changed in the meantime. */
async function saveResult(env: CloudflareEnv, userId: string, toolMessageId: string, item: AgentBatchEmail): Promise<AgentEmailBatch> {
	for (let attempt = 0; ; attempt++) {
		const { content, batch } = await loadBatch(env, userId, toolMessageId);
		const updated = withItem(batch, item);
		try { await saveBatch(env, toolMessageId, content, updated); return updated; }
		catch (error) { if (attempt >= 2) throw error; }
	}
}

/** Runs one button press on the review table. Only the signed-in user reaches this; the assistant has no tool for it. */
export async function applyAgentEmailBatch(env: CloudflareEnv, user: SessionUser, request: AgentBatchRequest, publicOrigin?: string, locale?: string): Promise<AgentBatchResponse> {
	const { content, mailboxId, batch } = await loadBatch(env, user.id, request.toolMessageId);
	if (request.action === "check") {
		return { unfamiliarRecipients: await unfamiliarRecipients(env, user.id, { to: request.recipients.join(", "), cc: null, bcc: null }) };
	}
	if (batch.status === "cancelled") throw new Error("These emails were cancelled");
	if (request.action === "cancel") {
		const cancelled: AgentEmailBatch = { ...batch, status: "cancelled" };
		await saveBatch(env, request.toolMessageId, content, cancelled);
		return { batch: cancelled };
	}
	const current = batch.items.find((item) => item.id === request.item.id);
	if (!current) throw new Error("Email not found");
	if (current.status !== "pending" && current.status !== "failed") throw new Error("This email was already handled");
	const context = { env, user, mailboxId, origin: "chat" as const };
	const sender = await getBatchSender(context);
	// The table shows the sending address, so a different one needs a new proposal.
	if (sender.fromAddr !== batch.from) throw new Error("The sending address changed. Ask the assistant to prepare the emails again.");
	const item: AgentBatchEmail = { ...current, to: request.item.to, subject: request.item.subject, body: request.item.body, status: "sending", error: undefined };
	await saveBatch(env, request.toolMessageId, content, withItem(batch, item));
	let result: AgentBatchEmail;
	try {
		if (request.action === "send") {
			const { text, html } = formatAgentDraftBody(item.body);
			if (!text) throw new Error("Email body is empty");
			await sendEmail(env, { userId: user.id, mailboxId, from: sender.fromAddr, to: item.to, subject: item.subject, text, html, publicOrigin, locale });
			result = { ...item, status: "sent" };
		} else {
			await createDraft(context, { to: item.to, subject: item.subject, body: item.body });
			result = { ...item, status: "drafted" };
		}
	} catch (error) {
		result = { ...item, status: "failed", error: (error instanceof Error ? error.message : "Failed").slice(0, 300) };
	}
	return { batch: await saveResult(env, user.id, request.toolMessageId, result) };
}
