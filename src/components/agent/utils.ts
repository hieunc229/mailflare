import type { Translator } from "../../lib/i18n/utils";
import type { KeyboardEvent } from "react";
// The explicit extension lets the node:test suite load this file directly.
// @ts-expect-error TS5097: allowImportingTsExtensions is off
import { mcpCallDetail } from "../../lib/agent/mcp/activity-utils.ts";
import type { AgentActionProposal, AgentDraftAction, AgentEmailReference, AgentEvent, AgentMessage, AgentTurn, QueuedAgentMessage } from "./types";

export function enqueueAgentMessage(messages: QueuedAgentMessage[], text: string): QueuedAgentMessage[] {
	return [...messages, { id: crypto.randomUUID(), text: text.trim() }];
}

export function removeQueuedAgentMessage(messages: QueuedAgentMessage[], id: string): QueuedAgentMessage[] {
	return messages.filter((item) => item.id !== id);
}

export function editQueuedAgentMessage(messages: QueuedAgentMessage[], id: string, text: string): QueuedAgentMessage[] {
	return messages.map((item) => item.id === id ? { ...item, text: text.trim() } : item);
}

export function steerQueuedAgentMessage(messages: QueuedAgentMessage[], id: string): QueuedAgentMessage[] {
	const selected = messages.find((item) => item.id === id);
	return selected ? [selected, ...messages.filter((item) => item.id !== id)] : messages;
}

export async function consumeAgentStream(response: Response, onEvent: (event: AgentEvent) => void) {
	if (!response.body) throw new Error("Assistant stream is unavailable");
	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let pending = "";
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		pending += decoder.decode(value, { stream: true });
		const lines = pending.split("\n");
		pending = lines.pop() ?? "";
		for (const line of lines) if (line.trim()) onEvent(JSON.parse(line) as AgentEvent);
	}
	if (pending.trim()) onEvent(JSON.parse(pending) as AgentEvent);
}

export function draftFromToolResult(result: unknown): { draftId: string; revision: number } | null {
	if (!result || typeof result !== "object") return null;
	const value = result as { draftId?: unknown; revision?: unknown; status?: unknown };
	return value.status !== "sent" && typeof value.draftId === "string" && typeof value.revision === "number" ? { draftId: value.draftId, revision: value.revision } : null;
}

export function draftFromToolContent(content: string) {
	if (!content.startsWith("{")) return null;
	try { return draftFromToolResult(JSON.parse(content)); }
	catch { return null; }
}

export function uniqueAgentDraftActions(messages: AgentMessage[]): AgentDraftAction[] {
	const byDraft = new Map<string, AgentDraftAction>();
	for (const item of messages) {
		if (item.role !== "tool" || item.toolState === "running" || item.toolState === "failed") continue;
		const result = parseAgentToolContent(item.content);
		if (result?.status === "sent" && typeof result.draftId === "string") {
			byDraft.delete(result.draftId);
			continue;
		}
		const draft = result ? draftFromToolResult(result) : null;
		if (!result || !draft) continue;
		const current = byDraft.get(draft.draftId);
		if (current && draft.revision < current.revision) continue;
		const scheduledAt = Object.prototype.hasOwnProperty.call(result, "scheduledAt")
			? (typeof result.scheduledAt === "string" && result.scheduledAt ? result.scheduledAt : null)
			: (current?.scheduledAt ?? null);
		byDraft.set(draft.draftId, { messageId: item.id, draftId: draft.draftId, revision: draft.revision, scheduledAt });
	}
	return [...byDraft.values()];
}

export function markAgentDraftSent(messages: AgentMessage[], draftId: string): AgentMessage[] {
	return messages.map((item) => {
		if (item.role !== "tool") return item;
		const result = parseAgentToolContent(item.content);
		return result?.draftId === draftId ? { ...item, content: JSON.stringify({ ...result, status: "sent" }) } : item;
	});
}

export function readAgentConversationId(mailboxId: string): string | null {
	try { return localStorage.getItem(`mailflare-assistant-conversation:${mailboxId}`); }
	catch { return null; }
}

export function saveAgentConversationId(mailboxId: string, conversationId: string | null) {
	try {
		const key = `mailflare-assistant-conversation:${mailboxId}`;
		if (conversationId) localStorage.setItem(key, conversationId);
		else localStorage.removeItem(key);
	} catch { /* Storage is optional. */ }
}

export function resizeAgentInput(input: HTMLTextAreaElement | null) {
	if (!input) return;
	const style = getComputedStyle(input);
	const lineHeight = parseFloat(style.lineHeight) || 20;
	const spacing = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
	const minHeight = lineHeight + spacing;
	const maxHeight = lineHeight * 4 + spacing;
	if (!input.value) {
		input.style.height = `${minHeight}px`;
		return;
	}
	input.style.height = "auto";
	input.style.height = `${Math.min(maxHeight, Math.max(minHeight, input.scrollHeight + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth)))}px`;
	input.style.overflowY = input.scrollHeight + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth) > maxHeight ? "auto" : "hidden";
}

export function isAgentScrollAtBottom(container: HTMLElement): boolean {
	return container.scrollHeight - container.scrollTop - container.clientHeight <= 2;
}

export function shouldSubmitAgentInput(event: KeyboardEvent<HTMLTextAreaElement>) {
	return event.key === "Enter" && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && !event.nativeEvent.isComposing;
}

export function appendAgentReasoning(messages: AgentMessage[], assistantId: string, text: string): AgentMessage[] {
	// Thinking goes on in the same block until something else, such as a tool, comes after it.
	const prefix = `${assistantId}:reasoning:`;
	const last = messages[messages.length - 1];
	const existing = !!last?.id.startsWith(prefix);
	const reasoningId = existing ? last!.id : `${prefix}${messages.length}`;
	// The block has lasted from its first words to its latest ones.
	const now = Date.now();
	const updated = messages.map((item) => item.id === reasoningId ? { ...item, content: item.content + text, durationMs: now - Date.parse(item.createdAt!) } : item);
	return existing ? updated : [...updated, { id: reasoningId, role: "reasoning", content: text, createdAt: new Date(now).toISOString(), durationMs: 0 }];
}

/** Text written before a tool call is not the answer: it moves from the reply to a note among the steps. */
export function moveAgentTextToNote(messages: AgentMessage[], assistantId: string, text: string): AgentMessage[] {
	const updated = messages.map((item) => item.id === assistantId && item.content.endsWith(text) ? { ...item, content: item.content.slice(0, -text.length) } : item);
	return [...updated, { id: `${assistantId}:note:${messages.length}`, role: "note", content: text }];
}

/** Tool calls that follow each other become one group; anything else, such as thinking or a failed call, ends it. */
export function groupAgentActivity(activity: AgentMessage[]): AgentMessage[][] {
	const groups: AgentMessage[][] = [];
	for (const item of activity) {
		const previous = groups[groups.length - 1];
		if (isFoldableTool(item) && previous && isFoldableTool(previous[0]!)) previous.push(item);
		else groups.push([item]);
	}
	return groups;
}

function isFoldableTool(item: AgentMessage): boolean {
	return item.role === "tool" && item.toolState !== "failed";
}

/** A group of tool calls as one line: "Listed emails, read email, drafted reply…". */
export function agentToolGroupLabel(items: AgentMessage[], t: Translator): string {
	const names = [...new Set(items.map((item) => agentToolText(item.toolName, "completed", t) ?? (item.toolName ?? "tool").replace(/_/g, " ")))];
	// Only an ordinary capitalised word is lowered, so names such as "MCP" or "E-Mails" keep their capitals.
	const list = names.slice(0, 3).map((name, index) => index && /^.[\p{Ll} ]/u.test(name) ? name.charAt(0).toLocaleLowerCase() + name.slice(1) : name).join(", ");
	return `${names.length > 3 ? t("agent.turn.more", { list, count: names.length - 3 }) : list}…`;
}

export function normalizeAgentHistory(messages: AgentMessage[]): AgentMessage[] {
	return messages.map((item) => {
		if (item.role !== "tool") return item;
		// Saved as "__reasoning__:<milliseconds>"; older chats have no time.
		const [kind, duration] = (item.toolName ?? "").split(":");
		if (kind === "__reasoning__") return { ...item, role: "reasoning" as const, durationMs: duration ? Number(duration) : undefined };
		return item.toolName === "__note__" ? { ...item, role: "note" as const } : { ...item, recordId: item.id };
	});
}

export function groupAgentMessages(messages: AgentMessage[]): AgentTurn[] {
	const turns: AgentTurn[] = [];
	for (const item of messages) {
		if (item.role === "user" || !turns.length) turns.push({ id: item.id, user: null, assistant: null, activity: [], durationMs: null, running: false, writing: false });
		const turn = turns[turns.length - 1]!;
		if (item.role === "user") turn.user = item;
		// A reply resumed after an approval adds to the one before it.
		else if (item.role === "assistant" || item.role === "system") {
			turn.writing = !!item.pending && !!item.content;
			turn.assistant = turn.assistant ? { ...item, content: [turn.assistant.content, item.content].filter(Boolean).join("\n\n") } : item;
		}
		else turn.activity.push(item);
	}
	for (const turn of turns) {
		turn.running = !!turn.assistant?.pending;
		if (typeof turn.assistant?.durationMs === "number") turn.durationMs = turn.assistant.durationMs;
		else if (turn.user?.createdAt && turn.assistant?.createdAt) {
			const duration = Date.parse(turn.assistant.createdAt) - Date.parse(turn.user.createdAt);
			if (Number.isFinite(duration) && duration >= 0) turn.durationMs = duration;
		}
	}
	return turns;
}

/** Drops Markdown tables from a reply, for when the same rows are already shown as a card. */
export function stripMarkdownTables(content: string): string {
	const isRow = (line: string) => /^\s*\|.*\|\s*$/.test(line);
	return content.split("\n").filter((line) => !isRow(line)).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function formatAgentDuration(durationMs: number): string {
	if (durationMs < 1_000) return "<1s";
	const seconds = Math.round(durationMs / 1_000);
	if (seconds < 60) return `${seconds}s`;
	return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;
}

export const AGENT_CHANGE_TOOL_NAMES = ["star_emails", "snooze_emails", "move_to_folder", "set_follow_up", "create_inbox_rule", "unsubscribe_sender", "save_template", "add_note"] as const;

export function isAgentChangeAction(action: string): action is typeof AGENT_CHANGE_TOOL_NAMES[number] {
	return (AGENT_CHANGE_TOOL_NAMES as readonly string[]).includes(action);
}

export const AGENT_TOOL_NAMES = [
	"list_emails", "get_current_email", "list_templates", "get_template", "read_file", "propose_emails", "read_attachment", "search_contacts", "list_folders", "list_follow_ups", "search_docs", ...AGENT_CHANGE_TOOL_NAMES, "mcp_list_servers", "mcp_list_tools", "mcp_call_tool", "get_email", "get_thread", "search_emails", "draft_email", "draft_reply", "mark_email_read", "move_email", "move_emails",
	"discard_draft", "get_schedule", "search_events", "get_event", "create_event", "update_events", "delete_events", "find_free_time", "get_calendars",
] as const;

type AgentToolName = typeof AGENT_TOOL_NAMES[number];

function agentToolText(name: string | null | undefined, part: "running" | "completed" | "description", t: Translator): string | null {
	return (AGENT_TOOL_NAMES as readonly string[]).includes(name ?? "") ? t(`agent.tool.${name as AgentToolName}.${part}`) : null;
}

export function agentEmailHref(email: Pick<AgentEmailReference, "id" | "status" | "url">): string {
	if (email.url?.startsWith("/") && !email.url.startsWith("//")) return email.url;
	const folder = email.status === "sent" || email.status === "archived" || email.status === "trash" || email.status === "spam" || email.status === "draft" ? email.status === "draft" ? "drafts" : email.status : "inbox";
	return `/${folder}/${encodeURIComponent(email.id)}`;
}

export function agentDraftIdFromHref(href: string | null | undefined): string | null {
	const match = /^\/drafts\/([^/?#]+)\/?(?:[?#].*)?$/.exec(href ?? "");
	if (!match) return null;
	try { return decodeURIComponent(match[1]); }
	catch { return null; }
}

export function agentDraftIdForEmail(email: Pick<AgentEmailReference, "id" | "status" | "url">): string | null {
	return email.status === "draft" ? email.id : agentDraftIdFromHref(email.url);
}

export function parseAgentToolContent(content: string): Record<string, unknown> | null {
	if (!content.startsWith("{")) return null;
	try { const result: unknown = JSON.parse(content); return result && typeof result === "object" && !Array.isArray(result) ? result as Record<string, unknown> : null; }
	catch { return null; }
}

export function agentActionProposal(content: string): AgentActionProposal | null {
	const value = parseAgentToolContent(content);
	return value && (value.action === "move_email" || value.action === "move_emails" || value.action === "mark_email_read" || value.action === "discard_draft" || value.action === "edit_draft" || value.action === "mcp_call_tool" || isAgentChangeAction(String(value.action))) && (value.status === "pending_approval" || value.status === "processing" || value.status === "approved" || value.status === "denied" || value.status === "failed") ? value as AgentActionProposal : null;
}

export function agentToolLabel(name: string | null | undefined, state: AgentMessage["toolState"], content: string, t: Translator, detail?: string): { label: string; description: string } {
	const display = baseToolLabel(name, state, content, t);
	if ((name === "get_template" || name === "read_file" || name === "propose_emails") && state !== "failed") {
		const about = detail ?? agentToolDetail(name, parseAgentToolContent(content));
		return { ...display, label: about ? `${display.label} — ${about}` : display.label };
	}
	if (!name?.startsWith("mcp_")) return display;
	const result = parseAgentToolContent(content);
	const label = result?.status === "pending_approval" ? t("agent.mcp.waiting") : result?.status === "denied" ? t("agent.mcp.declined") : state === "failed" || result?.status === "failed" ? t("agent.mcp.failed", { step: display.label }) : display.label;
	const about = detail ?? mcpCallDetail(name, result);
	return { ...display, label: about ? `${label} — ${about}` : label };
}

/** What a step was about, from its stored result: a template title, a file name or the number of emails. */
function agentToolDetail(name: string, result: Record<string, unknown> | null): string | undefined {
	if (name === "propose_emails") return Array.isArray(result?.items) ? String(result.items.length) : undefined;
	const about = name === "get_template" ? result?.title : result?.file;
	return typeof about === "string" ? about : undefined;
}

function baseToolLabel(name: string | null | undefined, state: AgentMessage["toolState"], content: string, t: Translator): { label: string; description: string } {
	const fallback = (name ?? "Tool").replace(/_/g, " ");
	const description = agentToolText(name, "description", t);
	if (description === null) return { label: fallback.charAt(0).toUpperCase() + fallback.slice(1), description: t("agent.tool.fallbackDescription") };
	if (state === "running") return { label: agentToolText(name, "running", t)!, description };
	const result = parseAgentToolContent(content);
	if (isAgentChangeAction(name ?? "") && result?.status === "pending_approval") return { label: t("agent.action.waiting"), description };
	const emails = Array.isArray(result?.emails) ? result.emails.length : typeof result?.id === "string" || typeof result?.emailId === "string" ? 1 : null;
	if ((name === "search_emails" || name === "list_emails") && emails !== null) return { label: t(name === "search_emails" ? "agent.tool.searchedCount" : "agent.tool.listedCount", { count: emails }), description };
	if (name === "get_thread" && emails !== null) return { label: t("agent.tool.threadCount", { count: emails }), description };
	if ((name === "move_emails" || name === "move_email") && emails !== null) return { label: t(result?.status === "approved" ? "agent.tool.movedCount" : "agent.tool.preparedCount", { count: emails }), description };
	if (result?.status === "confirmation_required") return { label: t("agent.calendarReview.title"), description };
	return { label: agentToolText(name, "completed", t)!, description };
}
