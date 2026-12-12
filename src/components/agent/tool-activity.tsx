"use client";

import { BellOff, CalendarDays, ChevronDown, Clock, FileText, FolderInput, HelpCircle, Inbox, LoaderCircle, MailCheck, MailOpen, MailPlus, Note, PenLine, Reply, Search, Send, Server, Sparkles, Star, Tag, Trash2, Users, Wrench } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/design-system";
import type { AgentDraftAction, AgentEmailReference, AgentMessage, AgentTurnProps } from "./types";
import { agentActionProposal, agentToolGroupLabel, agentToolLabel, formatAgentDuration, draftFromToolContent, isAgentChangeAction, parseAgentToolContent } from "./utils";
import { AgentEmailLink } from "./email-link";

function emailReferences(value: Record<string, unknown>): AgentEmailReference[] {
	if (Array.isArray(value.emails)) return value.emails.filter((item): item is AgentEmailReference => !!item && typeof item === "object" && typeof item.id === "string");
	if (typeof value.id === "string" && typeof value.subject === "string") return [value as AgentEmailReference];
	return [];
}

const ROW = "flex w-fit max-w-full cursor-pointer list-none items-center gap-2 text-sm text-fg-muted [&::-webkit-details-marker]:hidden";

/** The first match wins, so the more exact names come first. */
const TOOL_ICONS: [RegExp, typeof Wrench][] = [
	[/^mcp_/, Server],
	[/search_docs/, HelpCircle],
	[/contact/, Users],
	[/calendar|event|meeting|booking/, CalendarDays],
	[/note/, Note],
	[/label/, Tag],
	[/template|file|attachment/, FileText],
	[/unsubscribe/, BellOff],
	[/follow_up|snooze|schedule/, Clock],
	[/star/, Star],
	[/folder|move/, FolderInput],
	[/discard|delete|trash/, Trash2],
	[/reply/, Reply],
	[/draft|edit/, PenLine],
	[/propose/, MailPlus],
	[/send/, Send],
	[/search/, Search],
	[/mark_/, MailCheck],
	[/list_/, Inbox],
	[/email|thread|mail/, MailOpen],
];

/** A step's icon, turning into a spinner while the step is running. */
function StepIcon({ icon: Icon, running }: { icon: typeof Wrench; running: boolean }) {
	return running ? <LoaderCircle size={14} className="shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Icon size={14} className="shrink-0" aria-hidden="true" />;
}

function toolIcon(name: string | null | undefined) {
	return TOOL_ICONS.find(([pattern]) => pattern.test(name ?? ""))?.[1] ?? Wrench;
}

/** One stretch of thinking: closed until opened, with a spinner while it is still coming in. */
export function AgentThinking({ content, running, durationMs }: { content: string; running: boolean; durationMs?: number }) {
	const { t } = useLanguage();
	// Before any words arrive there is nothing to open.
	if (!content) return <p role="status" className="flex items-center gap-2 text-sm text-fg-muted"><StepIcon icon={Sparkles} running={running} />{t("agent.turn.thinking")}</p>;
	return <details className="group/thinking">
		<summary className={ROW}>
			<StepIcon icon={Sparkles} running={running} />
			<span className="truncate min-w-0">{running ? t("agent.turn.thinking") : durationMs === undefined ? t("agent.turn.thought") : t("agent.turn.thoughtFor", { duration: formatAgentDuration(durationMs) })}</span>
			<ChevronDown size={14} className="hidden shrink-0 group-open/thinking:block" aria-hidden="true" />
		</summary>
		<p className="ml-2 mt-2 whitespace-pre-wrap break-words border-l border-line pl-4 text-sm text-fg-muted">{content}</p>
	</details>;
}

/** Several tool calls in a row, folded into one line that names them, with the first call's icon. */
export function AgentToolGroup({ items }: { items: AgentMessage[] }) {
	const { t } = useLanguage();
	const running = items.some((item) => item.toolState === "running");
	return <details className="group/tools">
		<summary className={ROW}>
			<StepIcon icon={toolIcon(items[0]!.toolName)} running={running} />
			<span className="truncate min-w-0">{agentToolGroupLabel(items, t)}</span>
			<ChevronDown size={14} className="hidden shrink-0 group-open/tools:block" aria-hidden="true" />
		</summary>
		<div className="ml-2 mt-3 space-y-3 border-l border-line pl-4">{items.map((item) => <AgentToolActivity key={item.id} item={item} />)}</div>
	</details>;
}

export function AgentToolActivity({ item }: { item: AgentMessage }) {
	const { t } = useLanguage();
	const display = agentToolLabel(item.toolName, item.toolState, item.content, t, item.detail);
	const result = parseAgentToolContent(item.content);
	const emails = result ? emailReferences(result) : [];
	return <details className="group/tool">
		<summary className={ROW}>
			<StepIcon icon={toolIcon(item.toolName)} running={item.toolState === "running"} />
			<span className="truncate min-w-0">{display.label}</span>
			<ChevronDown size={14} className="hidden shrink-0 group-open/tool:block" aria-hidden="true" />
		</summary>
		<div className="mt-2 space-y-2 pl-6 text-xs text-fg-muted">
			<p>{display.description}</p>
			{emails.length > 0 && <ul className="space-y-1.5">{emails.map((email) => <li key={email.id} className="break-words"><AgentEmailLink email={email} className="font-medium text-blue-700 hover:underline" />{email.from && <span className="text-neutral-500"> · {email.from}</span>}{email.snippet && <p className="line-clamp-2 text-neutral-500">{email.snippet}</p>}</li>)}</ul>}
			{result && Object.entries(result).filter(([key, value]) => !["emails", "text", "attachments", "result", "id", "subject", "from", "snippet", "url", "reviewUrl", "action", "status", "serverId", "serverUrl", "saved", "note", "body", "threadTruncated", "contentTrust"].includes(key) && value !== null && typeof value !== "object").map(([key, value]) => <p key={key} className="break-words"><span className="text-neutral-500">{key.replace(/([A-Z])/g, " $1")}: </span>{String(value)}</p>)}
			{Array.isArray(result?.templates) && result.templates.length > 0 && <p className="break-words">{result.templates.join(", ")}</p>}
			{typeof result?.body === "string" && <p className="max-h-36 overflow-y-auto whitespace-pre-wrap break-words">{result.body}</p>}
			{typeof result?.text === "string" && <p className="max-h-36 overflow-y-auto whitespace-pre-wrap break-words">{result.text}</p>}
			{Array.isArray(result?.attachments) && result.attachments.length > 0 && <p>{t("agent.activity.attachments", { list: result.attachments.map((file: { filename?: string }) => file.filename || t("agent.activity.attachment")).join(", ") })}</p>}
			{!result && item.content && <p className="whitespace-pre-wrap break-words">{item.content}</p>}
		</div>
	</details>;
}

export function AgentDraftActions({ action, onOpenDraft, onApproveDraft, approvingId }: { action: AgentDraftAction } & Pick<AgentTurnProps, "onOpenDraft" | "onApproveDraft" | "approvingId">) {
	const { t } = useLanguage();
	return <div className="flex flex-wrap items-center justify-end gap-3 text-xs">
		<button type="button" onClick={() => onOpenDraft(action.draftId)} className="text-blue-700 hover:underline">{t("agent.activity.editDraft")}</button>
		<button type="button" className="rounded-lg bg-blue-600 px-3 py-2 font-medium text-white disabled:opacity-50" disabled={approvingId === action.draftId} onClick={() => onApproveDraft(action.draftId, action.revision)}>{action.scheduledAt ? t("agent.activity.schedule") : t("agent.activity.approveSend")}</button>
	</div>;
}

export function AgentPendingActions({ item, onApproveAction, approvingId }: Pick<AgentTurnProps, "onApproveAction" | "approvingId"> & { item: AgentMessage }) {
	const { t } = useLanguage();
	const proposal = agentActionProposal(item.content);
	if (proposal?.link && /^https?:\/\//i.test(proposal.link)) return <p className="text-xs"><a href={proposal.link} target="_blank" rel="noopener noreferrer" className="break-all font-medium underline">{t("agent.action.finishUnsubscribe")}</a></p>;
	if (proposal?.status !== "pending_approval" || draftFromToolContent(item.content)) return null;
	if (isAgentChangeAction(proposal.action)) return <div className="space-y-2 text-xs">
		<p className="font-medium">{t(`agent.action.${proposal.action}`)}</p>
		{proposal.emails && <ul className="space-y-1">{proposal.emails.map((email) => <li key={email.id}><AgentEmailLink email={email} className="font-medium underline" /></li>)}</ul>}
		<pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-3">{JSON.stringify(proposal.changes, null, 2)}</pre>
		<div className="flex justify-end"><Button type="button" size="sm" disabled={!item.recordId || approvingId === item.id} onClick={() => onApproveAction(item)}>{approvingId === item.id ? t("agent.activity.approving") : t("agent.action.approve")}</Button></div>
	</div>;
	if (proposal.action === "mcp_call_tool") return <div className="space-y-2 text-xs">
		<p className="break-words font-medium">{t("agent.mcp.approvalTitle", { server: proposal.server ?? "", tool: proposal.tool ?? "" })}</p>
		<pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-3">{JSON.stringify(proposal.changes, null, 2)}</pre>
		<div className="flex flex-wrap items-center justify-end gap-3">
			<Button type="button" variant="ghost" size="sm" disabled={!item.recordId || approvingId === item.id} onClick={() => onApproveAction(item, "deny")}>{t("agent.mcp.deny")}</Button>
			{proposal.saved && <Button type="button" variant="outline" size="sm" disabled={!item.recordId || approvingId === item.id} onClick={() => onApproveAction(item, "always")}>{t("agent.mcp.alwaysAllow")}</Button>}
			<Button type="button" size="sm" disabled={!item.recordId || approvingId === item.id} onClick={() => onApproveAction(item)}>{approvingId === item.id ? t("agent.activity.approving") : t("agent.mcp.run")}</Button>
		</div>
	</div>;
	return <div className="space-y-2 text-xs">
		{proposal.emails && <ul className="space-y-1">{proposal.emails.map((email) => <li key={email.id}><AgentEmailLink email={email} className="text-blue-700 hover:underline" /></li>)}</ul>}
		{proposal.changes && <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-3">{JSON.stringify(proposal.changes, null, 2)}</pre>}
		<div className="flex flex-wrap items-center justify-end gap-3">
			<button type="button" className="rounded-lg bg-blue-600 px-3 py-2 font-medium text-white disabled:opacity-50" disabled={!item.recordId || approvingId === item.id} onClick={() => onApproveAction(item)}>{approvingId === item.id ? t("agent.activity.approving") : proposal.action === "edit_draft" ? t("agent.calendarReview.confirmUpdate") : proposal.action === "discard_draft" ? t("agent.activity.approveDiscard") : proposal.action === "mark_email_read" ? t("agent.activity.approveStatus") : t("agent.activity.approveMove", { destination: proposal.destination })}</button>
		</div>
	</div>;
}
