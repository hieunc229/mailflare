import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { messages } from "@mailflare/plugin-sdk/host/db/schema";
import { htmlToReadableText } from "@mailflare/plugin-sdk/host/lib/email/reply-content-utils";
import { findTemplate, linksAsText } from "@mailflare/plugin-sdk/host/lib/agent/template-utils";
import type { AgentTemplateScope } from "@mailflare/plugin-sdk/host/lib/agent/types";

const MAX_TEMPLATE_CHARS = 8_000;

export const TEMPLATE_TOOL_NAMES = ["list_templates", "get_template"] as const;

async function listUserTemplates({ env, user, mailboxIds }: AgentTemplateScope) {
	if (mailboxIds && !mailboxIds.length) return [];
	return getDb(env)
		.select({ title: messages.subject, htmlBody: messages.htmlBody, textBody: messages.textBody })
		.from(messages)
		.where(and(eq(messages.userId, user.id), eq(messages.status, "template"), ...(mailboxIds ? [inArray(messages.mailboxId, mailboxIds)] : [])))
		.orderBy(desc(messages.createdAt))
		.limit(200);
}

/** The user's own templates: all of them in the chat, and only those saved under a key's mailboxes over MCP. */
export function templateTools(scope: AgentTemplateScope) {
	return {
		list_templates: {
			description: "List the titles of the user's saved email templates.",
			inputSchema: z.object({}),
			execute: async () => ({ templates: (await listUserTemplates(scope)).map((row) => row.title ?? "") }),
		},
		get_template: {
			description: "Read a saved email template by title, as text. Fill placeholders such as {{name}} or [Name] with each recipient's own details.",
			inputSchema: z.object({ title: z.string().trim().min(1).max(200) }),
			execute: async ({ title }: { title: string }) => {
				const rows = await listUserTemplates(scope);
				const found = findTemplate(rows, title);
				if (!found) throw new Error(`No template called "${title}". Saved templates: ${rows.map((row) => row.title).join(", ") || "none"}.`);
				const body = found.htmlBody ? htmlToReadableText(linksAsText(found.htmlBody)) : found.textBody ?? "";
				return { title: found.title, body: body.slice(0, MAX_TEMPLATE_CHARS) };
			},
		},
	};
}
