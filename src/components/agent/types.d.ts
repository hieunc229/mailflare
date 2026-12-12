import type { McpServerInput, McpTemporaryServer } from "@/lib/agent/mcp/types";
import type { AgentBatchEmail, AgentChangeToolName, AgentChatFile } from "@/lib/agent/types";

export type ChatFileChipsProps = { files: AgentChatFile[]; onRemove: (name: string) => void };
export type EmailBatchCardProps = { item: AgentMessage; onUpdate: (id: string, content: string) => void };
export type EmailBatchEditorProps = { email: AgentBatchEmail; editable: boolean; onChange: (email: AgentBatchEmail) => void; onClose: () => void };

export type McpApprovalChoice = "always" | "deny";
export type McpOfferResult = { temporary: McpTemporaryServer[]; saved: McpServerInput[]; known: McpServerInput[]; error: string | null };
export type McpPendingServersProps = { servers: McpTemporaryServer[]; busy: boolean; onSave: (server: McpTemporaryServer, always: boolean) => void; onRemove: (server: McpTemporaryServer) => void };

export type AgentEvent =
	| { type: "conversation"; conversationId: string }
	| { type: "text"; text: string }
	| { type: "reasoning"; text: string }
	| { type: "reclassify"; text: string }
	| { type: "tool"; id: string; name: string; state: "running" | "complete" | "failed"; result?: unknown; recordId?: string; detail?: string }
	| { type: "error"; message: string }
	| { type: "done" };

export type AgentMessage = { id: string; role: "user" | "assistant" | "system" | "tool" | "reasoning" | "note"; content: string; toolName?: string | null; toolState?: "running" | "used" | "failed"; recordId?: string; createdAt?: string; durationMs?: number; pending?: boolean; detail?: string; /** Why this reply failed. */ error?: string };
export type AgentEmailReference = { id: string; subject?: string | null; status?: string; from?: string; snippet?: string; url?: string };
export type AgentEmailLinkProps = { email: AgentEmailReference; className: string };
export type AgentActionProposal = { action: "move_email" | "move_emails" | "mark_email_read" | "discard_draft" | "edit_draft" | "mcp_call_tool" | AgentChangeToolName; input?: Record<string, unknown>; link?: string; server?: string; tool?: string; saved?: boolean; changes?: Record<string, unknown>; status: "pending_approval" | "processing" | "approved" | "denied" | "failed"; emailId?: string; emailIds?: string[]; destination?: string; read?: boolean; draftId?: string; expectedRevision?: number; emails?: AgentEmailReference[] };
export type AgentTurn = { id: string; user: AgentMessage | null; assistant: AgentMessage | null; activity: AgentMessage[]; durationMs: number | null; running: boolean; /** The answer is coming in. */ writing: boolean };
export type AgentDraftAction = { messageId: string; draftId: string; revision: number; scheduledAt: string | null };
export type AgentTurnProps = { turn: AgentTurn; draftActions: AgentDraftAction[]; onOpenDraft: (draftId: string) => void; onApproveDraft: (draftId: string, revision: number) => void; onApproveAction: (item: AgentMessage, choice?: McpApprovalChoice) => void; onUpdateItem: (id: string, content: string) => void; approvingId: string | null };

export type AgentSettings = { mailboxId: string; enabled: boolean; modelId: string | null; autoDraftEnabled: boolean; reviewerUserId: string | null; instructions: string; dailyLimit: number };

export type AgentPanelProps = {
	open: boolean;
	fullSize: boolean;
	onClose: () => void;
	/** Without it there is no full size button. */
	onToggleFullSize?: () => void;
	/** `page`: no card around it, the chat is the page itself. */
	variant?: "panel" | "page";
	/** Only the message box shows. */
	collapsed?: boolean;
	/** Where the header goes when it is not part of the panel. */
	headerSlot?: HTMLElement | null;
};
export type QueuedAgentMessage = { id: string; text: string };
export type QueuedAgentMessagesProps = { messages: QueuedAgentMessage[]; running: boolean; onRemove: (id: string) => void; onEdit: (id: string, text: string) => void; onSteer: (id: string) => void };

export type AgentPanelView = "chat" | "settings";
export type AgentConversation = { id: string; title: string };
export type AgentJob = { id: string; status: string; reason: string | null; draftId: string | null; sourceMessageId: string };
export type AgentProvider = { kind: string; model: string };
export type AgentSettingsResponse = { settings: AgentSettings; models: string[]; canManage: boolean; canConfigureProvider: boolean; providerConfigured: boolean; provider: AgentProvider | null; autoReplyEnabled: boolean; reviewers: { id: string; name: string; email: string }[] };
export type AgentConversationsResponse = { conversations: AgentConversation[] };
export type AgentJobsResponse = { jobs: AgentJob[] };
export type AgentHistoryResponse = { messages: AgentMessage[] };
export type AgentErrorResponse = { error?: string };
