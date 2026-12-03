import { authFetch } from "@/lib/auth/client";
import type { ReviewSnapshot } from "./send-review-types";
import type { McpTemporaryServer } from "@/lib/agent/mcp/types";

export async function requestDraftReview(draftId: string, expectedRevision: number): Promise<{ approvalId: string; snapshot: ReviewSnapshot }> {
	const response = await authFetch("/api/agent/approvals", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ draftId, expectedRevision }) });
	const result = await response.json() as { approvalId?: string; snapshot?: ReviewSnapshot; error?: string };
	if (!response.ok || !result.approvalId || !result.snapshot) throw new Error(result.error || "Could not open draft review");
	return { approvalId: result.approvalId, snapshot: result.snapshot };
}

export async function approveAgentAction(toolMessageId: string, options: { mcpServers?: McpTemporaryServer[]; always?: boolean; deny?: boolean; link?: string } = {}): Promise<Record<string, unknown>> {
	const response = await authFetch("/api/agent/actions/confirm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ toolMessageId, ...options }) });
	const result = await response.json() as Record<string, unknown>;
	if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "Could not approve action");
	return result;
}

/** Runs the unsubscribe itself, as the reader's button does. A page the user must finish comes back as a link. */
export async function requestUnsubscribe(emailId: string): Promise<{ link?: string }> {
	const response = await authFetch(`/api/messages/${encodeURIComponent(emailId)}/unsubscribe`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "unsubscribe" }) });
	const result = await response.json() as { method?: string; url?: string; error?: string };
	if (!response.ok) throw new Error(result.error || "Could not unsubscribe");
	return result.method === "link" ? { link: result.url } : {};
}
