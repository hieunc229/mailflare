import type { SessionUser } from "@/lib/auth/types";

export type EmailToolName = "list_emails" | "get_email" | "get_thread" | "search_emails" | "draft_email" | "draft_reply" | "edit_draft" | "review_draft_send" | "mark_email_read" | "move_email" | "move_emails" | "discard_draft";

export type AgentDraftEditInput = {
	draftId: string;
	expectedRevision: number;
	from?: string;
	to?: string;
	cc?: string | null;
	bcc?: string | null;
	subject?: string;
	body?: string;
	scheduledAt?: string | null;
	addAttachments?: { sourceEmailId: string; attachmentId: string }[];
	removeAttachmentIds?: string[];
};

export type AgentToolContext = {
	env: CloudflareEnv;
	user: SessionUser;
	mailboxId: string;
	origin: "chat" | "auto" | "mcp";
	mcpKeyId?: string;
	timeZone?: string;
};

export type AgentChangeToolName = keyof typeof import("./change-schema").changeToolSchemas;

/** Whose templates to read; `mailboxIds` narrows them to what an MCP key may use. */
export type AgentTemplateScope = { env: CloudflareEnv; user: SessionUser; mailboxIds?: string[] };

/** A file attached to the chat, already turned into text by the browser. It is never stored. */
export type AgentChatFile = { name: string; kind: "table" | "text"; content: string };
export type AgentTable = { columns: string[]; rows: string[][] };
export type AgentReadFileInput = { name?: string; query?: string; offset?: number; limit?: number };

export type AgentBatchEmailStatus = "pending" | "sending" | "sent" | "drafted" | "failed";
export type AgentBatchEmail = { id: string; name: string; to: string; subject: string; body: string; status: AgentBatchEmailStatus; error?: string };
export type AgentEmailBatch = { action: "propose_emails"; status: "pending_approval" | "cancelled"; title: string; from: string; items: AgentBatchEmail[]; skipped: string[]; note: string };
export type AgentBatchRequest =
	| { toolMessageId: string; action: "check"; recipients: string[] }
	| { toolMessageId: string; action: "cancel" }
	| { toolMessageId: string; action: "send" | "draft"; item: { id: string; to: string; subject: string; body: string } };
export type AgentBatchResponse = { batch?: AgentEmailBatch; unfamiliarRecipients?: string[]; error?: string };
