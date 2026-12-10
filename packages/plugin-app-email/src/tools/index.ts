import type { ToolEntry } from "@mailflare/plugin-sdk";
import { z } from "zod";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { agentSendApprovals, messages } from "@mailflare/plugin-sdk/host/db/schema";
import { eq } from "drizzle-orm";
import { EMAIL_TOOL_NAMES, emailToolDescriptions, emailToolSchemas, runEmailTool } from "@mailflare/plugin-sdk/host/lib/agent/tools";
import { editAgentDraft } from "@mailflare/plugin-sdk/host/lib/agent/edit-draft";
import { getAgentSendRequest, requestAgentSend } from "@mailflare/plugin-sdk/host/lib/agent/approvals/utils";
import { changeTools } from "@mailflare/plugin-sdk/host/lib/agent/change-tools";
import { emailBatchTool } from "@mailflare/plugin-sdk/host/lib/agent/email-batch-tool";
import type { EmailToolName } from "@mailflare/plugin-sdk/host/lib/agent/types";
import { listAccessibleMailboxes } from "@mailflare/plugin-sdk/host/lib/mailboxes/access";
import { entriesFromToolSet } from "@mailflare/plugin-sdk/host/lib/tools/from-tool-set";
import { ToolFailure } from "@mailflare/plugin-sdk/host/lib/tools/errors";
import type { ToolRunContext } from "@mailflare/plugin-sdk/host/lib/tools/types";
import { approveAgentSend } from "./approve-send";
import { currentEmailTool } from "./current-email-tool";
import { conversationTools } from "./conversation-tools";
import { readTools } from "./read-tools";
import { templateTools } from "./template-tools";

/*
 * What the Email app gives the Assistant and MCP. The mail logic itself (`runEmailTool`, drafts, send review) is shared
 * with the approval screens and the auto-reply agent, so it stays in `src/lib/agent`; the definitions, scopes and
 * which surface offers what are here. Nothing in this list exists while the Email app is off.
 */

const scopeByTool: Record<EmailToolName, string> = {
	list_emails: "mcp:read", get_email: "mcp:read", get_thread: "mcp:read", search_emails: "mcp:read",
	draft_email: "mcp:draft", draft_reply: "mcp:draft", edit_draft: "mcp:draft", review_draft_send: "mcp:request-send", mark_email_read: "mcp:organize", move_email: "mcp:organize", move_emails: "mcp:organize", discard_draft: "mcp:draft",
};

/** The twelve mail tools. Over MCP edit and send review have their own versions below, so they are Assistant only here. */
const mailTools: ToolEntry[] = EMAIL_TOOL_NAMES.map((name) => ({
	name,
	description: emailToolDescriptions[name],
	inputSchema: emailToolSchemas[name],
	assistant: true,
	...(name === "edit_draft" || name === "review_draft_send" ? {} : { mcp: { scope: scopeByTool[name], mailbox: true, untrusted: true, quiet: false } }),
	run: (context: ToolRunContext, input: unknown) => runEmailTool(context, name, input),
}));

const requestSend = z.object({ draftId: z.string(), expectedRevision: z.number().int().positive() });

const mcpOnly: ToolEntry[] = [
	{
		name: "list_mailboxes",
		description: "List mailboxes allowed for this key",
		inputSchema: z.object({}),
		assistant: false,
		mcp: { scope: "mcp:read", quiet: true },
		run: async (context: ToolRunContext) => {
			const accessible = await listAccessibleMailboxes(getDb(context.env), context.user);
			return accessible.filter((row) => context.mcp!.mailboxIds.includes(row.id)).map(({ id, localPart, hostname, displayName }) => ({ id, address: `${localPart}@${hostname}`, displayName }));
		},
	},
	{
		name: "update_draft",
		description: emailToolDescriptions.edit_draft,
		inputSchema: emailToolSchemas.edit_draft,
		assistant: false,
		mcp: { scope: "mcp:draft", mailbox: true, quiet: true },
		run: (context: ToolRunContext, input: Record<string, unknown>) => editAgentDraft({ env: context.env, user: context.user, mailboxId: context.mailboxId, origin: "mcp" }, input as never),
	},
	{
		name: "request_send",
		description: "Request human review of a draft; this never sends",
		inputSchema: requestSend,
		assistant: false,
		mcp: { scope: "mcp:request-send", mailbox: true, quiet: true },
		run: async (context: ToolRunContext, { draftId, expectedRevision }: z.infer<typeof requestSend>) => {
			const [draft] = await getDb(context.env).select({ mailboxId: messages.mailboxId }).from(messages).where(eq(messages.id, draftId)).limit(1);
			if (draft?.mailboxId !== context.mailboxId) throw new ToolFailure("Draft not found");
			const result = await requestAgentSend(context.env, context.user, draftId, expectedRevision, context.mcp!.keyId);
			return { ...result, reviewUrl: new URL(result.reviewUrl, context.env.APP_URL || context.mcp!.baseUrl).toString() };
		},
	},
	{
		name: "approve_send",
		description: "Release a draft and send review both created by this key. Only works when this key is allowed to approve its own sends; a request made in the web UI, another key's request, and an expired request are refused. An already-approved or in-flight request returns its current status instead of sending again. Unavailable on MySQL deployments, where the database cannot guarantee a single send. Returns the delivery status (queued or sent) and the message id.",
		inputSchema: z.object({ approvalId: z.string().min(1) }),
		assistant: false,
		// It checks scope and mailbox itself so that a refusal is recorded.
		mcp: { scope: "mcp:request-send", mailbox: true, selfChecked: true, destructive: true, idempotent: true, openWorld: true },
		run: async (context: ToolRunContext, { approvalId }: { approvalId: string }) => {
			const principal = { keyId: context.mcp!.keyId, user: context.user, scopes: context.mcp!.scopes, mailboxIds: context.mcp!.mailboxIds, canApproveOwnSends: context.mcp!.canApproveOwnSends };
			const result = await approveAgentSend(context.env, principal, { mailboxId: context.mailboxId, approvalId }, context.env.APP_URL || context.mcp!.baseUrl);
			if (!result.ok) throw new ToolFailure(result.error, { code: result.code, ...(result.status ? { status: result.status } : {}) });
			return { approvalId: result.approvalId, status: result.status, messageId: result.messageId };
		},
	},
	{
		name: "get_send_request",
		description: "Read the status of this key's send review request",
		inputSchema: z.object({ approvalId: z.string() }),
		assistant: false,
		mcp: { scope: "mcp:request-send", quiet: true },
		run: async (context: ToolRunContext, { approvalId }: { approvalId: string }) => {
			const [row] = await getDb(context.env).select({ keyId: agentSendApprovals.requestKeyId }).from(agentSendApprovals).where(eq(agentSendApprovals.id, approvalId)).limit(1);
			if (row?.keyId !== context.mcp!.keyId) throw new ToolFailure("Request not found");
			try {
				return await getAgentSendRequest(context.env, context.user, approvalId);
			} catch {
				throw new ToolFailure("Request not found");
			}
		},
	},
];

/** Saved templates: the Assistant sees all of the user's, an MCP key only those under its mailboxes. */
const templates = entriesFromToolSet((context) => templateTools({ env: context.env, user: context.user, mailboxIds: context.mcp?.mailboxIds }), { assistant: true }, {
	list_templates: { mcp: { scope: "mcp:read", readOnly: true, description: "List the titles of the user's saved email templates. Only templates saved under this key's mailboxes are returned." } },
	get_template: { mcp: { scope: "mcp:read", readOnly: true, description: "Read a saved email template by title, as text. Fill placeholders such as {{name}} or [Name] with each recipient's own details. Only templates saved under this key's mailboxes are returned." } },
});

/** Assistant only: what the chat shows and proposes. */
const assistantOnly: ToolEntry[] = [
	...entriesFromToolSet(readTools),
	...entriesFromToolSet(changeTools),
	{
		name: "get_current_email",
		description: currentEmailTool({} as never, null).description,
		inputSchema: currentEmailTool({} as never, null).inputSchema,
		run: (context: ToolRunContext & { openEmailId?: string | null }, input: unknown) => (currentEmailTool(context, context.openEmailId ?? null).execute as (input: unknown) => Promise<unknown>)(input),
	},
	{
		name: "propose_emails",
		description: emailBatchTool({} as never).description,
		inputSchema: emailBatchTool({} as never).inputSchema,
		run: (context: ToolRunContext, input: unknown) => (emailBatchTool(context).execute as (input: unknown) => Promise<unknown>)(input),
	},
];

export const emailTools: ToolEntry[] = [...mailTools, ...mcpOnly, ...conversationTools, ...templates, ...assistantOnly];
