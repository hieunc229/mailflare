import type { SessionUser } from "@/lib/auth/types";
import type { AgentToolContext } from "@/lib/agent/types";

/** What a tool's `run` receives, from the Assistant or from MCP. `mailboxId` is empty for tools that do not name a mailbox. */
export type ToolRunContext = AgentToolContext & {
	/** Set for MCP calls: the key and what it may do. */
	mcp?: { keyId: string; scopes: string[]; mailboxIds: string[]; canApproveOwnSends: boolean; baseUrl: string; authorization: string };
};

export type { SessionUser };
