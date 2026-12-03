import type { AgentBatchEmail, AgentEmailBatch } from "@/lib/agent/types";

export function parseEmailBatch(content: string): AgentEmailBatch | null {
	if (!content.startsWith("{")) return null;
	try {
		const value = JSON.parse(content) as AgentEmailBatch;
		return value?.action === "propose_emails" && Array.isArray(value.items) ? value : null;
	} catch { return null; }
}

/** Still waiting for the user: never handled, or it failed and can be tried again. */
export function isOpenBatchEmail(email: AgentBatchEmail): boolean {
	return email.status === "pending" || email.status === "failed";
}
