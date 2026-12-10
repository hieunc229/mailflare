import { z } from "zod";
import { runEmailTool } from "@mailflare/plugin-sdk/host/lib/agent/tools";
import type { AgentToolContext } from "@mailflare/plugin-sdk/host/lib/agent/types";

/** Chat only: what is open belongs to the browser session, so the MCP surface does not offer it. */
export function currentEmailTool(context: AgentToolContext, openEmailId: string | null) {
	return {
		description: "Get the email the user has open right now, with its body and attachment details. Call it every time the user refers to this email, this thread, this message or the open email, even if an email was discussed earlier, because they may have opened another one since. Reports when none is open.",
		inputSchema: z.object({
			includeThread: z.boolean().default(false).describe("Also return the other emails of its conversation. Set true when the user mentions the thread or conversation, or the task needs earlier messages, such as drafting a reply or working out what was agreed. Leave false for a question about this one email."),
		}),
		execute: async ({ includeThread }: { includeThread?: boolean }) => {
			if (!openEmailId) return { open: false, note: "No email is open. Ask which email the user means, or use list_emails or search_emails." };
			const email = await runEmailTool(context, "get_email", { emailId: openEmailId }) as object;
			if (!includeThread) return { open: true, ...email };
			const { emails, truncated } = await runEmailTool(context, "get_thread", { emailId: openEmailId }) as { emails: { id: string }[]; truncated: boolean };
			// The open email is already there in full.
			return { open: true, ...email, thread: emails.filter((item) => item.id !== openEmailId), threadTruncated: truncated };
		},
	};
}
