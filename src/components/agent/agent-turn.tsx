"use client";

import { useState } from "react";
import { ChevronRight, LoaderCircle } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import type { AgentTurnProps } from "./types";
import { formatAgentDuration, groupAgentActivity, stripMarkdownTables } from "./utils";
import { AgentDraftActions, AgentPendingActions, AgentThinking, AgentToolActivity, AgentToolGroup } from "./tool-activity";
import { AgentMarkdown } from "./markdown";
import { EmailBatchCard } from "./email-batch-card";

export function AgentTurnView({ turn, draftActions, onOpenDraft, onApproveDraft, onApproveAction, onUpdateItem, approvingId }: AgentTurnProps) {
	const { t } = useLanguage();
	const [workOpen, setWorkOpen] = useState(turn.running);
	const [prevRunning, setPrevRunning] = useState(turn.running);
	if (turn.running !== prevRunning) {
		setPrevRunning(turn.running);
		setWorkOpen(turn.running);
	}
	const turnDraftActions = draftActions.filter((action) => turn.activity.some((item) => item.id === action.messageId));
	// While the reply is being made there is always something in motion: the answer, a step, or thinking.
	const groups = groupAgentActivity(turn.activity);
	const thinkingLast = groups[groups.length - 1]?.[0]?.role === "reasoning";
	const waiting = turn.running && !turn.writing && !thinkingLast && !turn.activity.some((item) => item.toolState === "running");
	// The emails already show as a table to confirm, so the reply does not repeat them.
	const hasBatch = turn.activity.some((item) => item.role === "tool" && item.toolName === "propose_emails");
	const answer = hasBatch && turn.assistant?.content ? stripMarkdownTables(turn.assistant.content) : turn.assistant?.content;
	const workContent = <div className="mt-3 space-y-3">
		{groups.map((group, index) => {
			const item = group[0]!;
			if (item.role === "note") return <AgentMarkdown key={item.id} content={item.content} />;
			if (item.role === "reasoning") return <AgentThinking key={item.id} content={item.content} durationMs={item.durationMs} running={turn.running && index === groups.length - 1 && !turn.writing} />;
			return group.length > 1 ? <AgentToolGroup key={`${item.id}:group`} items={group} /> : <AgentToolActivity key={item.id} item={item} />;
		})}
		{waiting && <AgentThinking content="" running />}
		{!turn.running && !turn.activity.length && <p className="text-sm text-fg-muted">{t("agent.turn.noDetails")}</p>}
	</div>;
	return <div className="space-y-3 py-2">
		{turn.user && <div className="ml-auto w-fit max-w-[90%] whitespace-pre-wrap break-words rounded-2xl bg-blue-100/65 px-4 py-3 text-sm leading-relaxed text-fg">{turn.user.content}</div>}
		{(turn.assistant || turn.activity.length > 0) && <div className="space-y-3">
			{turn.running ? workContent : <details open={workOpen} onToggle={(event) => setWorkOpen(event.currentTarget.open)} className="group/process"><summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 py-1 text-sm text-fg-muted [&::-webkit-details-marker]:hidden"><span>{turn.durationMs !== null ? t("agent.turn.workedFor", { duration: formatAgentDuration(turn.durationMs) }) : t("agent.turn.workDetails")}</span><ChevronRight size={14} className="shrink-0 transition-transform group-open/process:rotate-90" aria-hidden="true" /></summary>{workContent}</details>}
			{answer && <AgentMarkdown content={answer} />}
				{turn.running && turn.writing && <p role="status" className="flex items-center gap-2 text-sm text-fg-muted"><LoaderCircle size={14} className="shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />{t("agent.turn.working")}</p>}
			{turn.assistant?.error && <p role="alert" className="break-words text-sm leading-relaxed text-danger">{turn.assistant.error}</p>}
			{turn.activity.filter((item) => item.role === "tool" && item.toolName === "propose_emails").map((item) => <EmailBatchCard key={`${item.id}:emails`} item={item} onUpdate={onUpdateItem} />)}
			{turnDraftActions.map((action) => <AgentDraftActions key={action.draftId} action={action} onOpenDraft={onOpenDraft} onApproveDraft={onApproveDraft} approvingId={approvingId} />)}
			{turn.activity.filter((item) => item.role === "tool").map((item) => <AgentPendingActions key={`${item.id}:actions`} item={item} onApproveAction={onApproveAction} approvingId={approvingId} />)}
		</div>}
	</div>;
}
