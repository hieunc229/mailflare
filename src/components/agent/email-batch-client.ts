import { authFetch } from "@/lib/auth/client";
import type { AgentBatchRequest, AgentBatchResponse } from "@/lib/agent/types";

export async function requestEmailBatch(body: AgentBatchRequest): Promise<AgentBatchResponse> {
	const response = await authFetch("/api/agent/email-batch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
	const result = await response.json() as AgentBatchResponse;
	if (!response.ok) throw new Error(result.error || "Could not process emails");
	return result;
}
