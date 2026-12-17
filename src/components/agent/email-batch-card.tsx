"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/components/language-provider";
import { Settings } from "@/components/icons";
import { Button, Checkbox, confirmDialog, Dialog, DialogContent, DialogHeader, DialogTitle, DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger, Field, IconButton, Input, Textarea } from "@/design-system";
import type { AgentBatchEmail, AgentEmailBatch } from "@/lib/agent/types";
import { requestEmailBatch } from "./email-batch-client";
import { isOpenBatchEmail, parseEmailBatch } from "./email-batch-utils";
import type { EmailBatchCardProps, EmailBatchEditorProps } from "./types";

/** The emails the assistant prepared, to read, edit and accept. Nothing leaves before a button is pressed. */
export function EmailBatchCard({ item, onUpdate }: EmailBatchCardProps) {
	const { t } = useLanguage();
	const [edits, setEdits] = useState<Record<string, AgentBatchEmail>>({});
	const [excluded, setExcluded] = useState<string[]>([]);
	const [editingId, setEditingId] = useState<string | null>(null);
	const [wrap, setWrap] = useState(false);
	const [showActions, setShowActions] = useState(false);
	const [menuOpen, setMenuOpen] = useState(false);
	const [working, setWorking] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const batch = parseEmailBatch(item.content);
	const recordId = item.recordId;
	if (!batch) return null;
	const rows = batch.items.map((row) => isOpenBatchEmail(row) ? edits[row.id] ?? row : row);
	const cancelled = batch.status === "cancelled";
	const open = cancelled ? [] : rows.filter(isOpenBatchEmail);
	const chosen = open.filter((row) => !excluded.includes(row.id));
	const editing = rows.find((row) => row.id === editingId) ?? null;
	const update = (next: AgentEmailBatch) => onUpdate(item.id, JSON.stringify(next));

	async function run(action: "send" | "draft" | "cancel") {
		if (!recordId) return;
		setWorking(true);
		setError(null);
		try {
			if (action === "cancel") {
				const { batch: next } = await requestEmailBatch({ toolMessageId: recordId, action });
				if (next) update(next);
				return;
			}
			if (action === "send") {
				const { unfamiliarRecipients = [] } = await requestEmailBatch({ toolMessageId: recordId, action: "check", recipients: chosen.map((row) => row.to.trim()) });
				const warning = unfamiliarRecipients.length ? `\n\n${t("agent.batch.unfamiliar", { list: unfamiliarRecipients.join(", ") })}` : "";
				if (!await confirmDialog({ title: t("agent.batch.confirmTitle", { count: chosen.length }), message: `${t("agent.batch.confirmMessage", { from: batch!.from })}${warning}`, confirmLabel: t("agent.batch.send", { count: chosen.length }) })) return;
			}
			// One request per email, so a failure stops at one row and each result shows as it lands.
			for (const row of chosen) {
				const { batch: next } = await requestEmailBatch({ toolMessageId: recordId, action, item: { id: row.id, to: row.to.trim(), subject: row.subject, body: row.body } });
				if (next) update(next);
			}
		} catch (cause) { setError(cause instanceof Error ? cause.message : t("agent.panel.approveFailed")); }
		finally { setWorking(false); }
	}

	return <div className="group/table mt-3 space-y-2 border-t border-line pt-3 text-sm">
		<div className="flex items-start justify-between gap-2">
			<div className="min-w-0">
				<p className="break-words font-medium">{t("agent.batch.heading", { title: batch.title, count: rows.length })}</p>
				<p className="break-words text-fg-muted">{t("agent.batch.from", { from: batch.from })}</p>
			</div>
			<div className={cn("shrink-0 opacity-0 transition-opacity focus-within:opacity-100 group-hover/table:opacity-100", menuOpen && "opacity-100")}>
				<DropdownMenu onOpenChange={setMenuOpen}>
					<DropdownMenuTrigger asChild><IconButton aria-label={t("agent.batch.tableSettings")}><Settings size={16} /></IconButton></DropdownMenuTrigger>
					<DropdownMenuContent align="end">
						<DropdownMenuCheckboxItem checked={wrap} onCheckedChange={setWrap} onSelect={(event) => event.preventDefault()}>{t("agent.batch.wrapText")}</DropdownMenuCheckboxItem>
						<DropdownMenuCheckboxItem checked={showActions} onCheckedChange={setShowActions} onSelect={(event) => event.preventDefault()}>{t("agent.batch.showActions")}</DropdownMenuCheckboxItem>
					</DropdownMenuContent>
				</DropdownMenu>
			</div>
		</div>
		<div>
			<div className="message-content max-h-96 overflow-y-auto">
				<table className={cn("w-full", !wrap && "table-fixed")}>
					<thead><tr><th className="w-8"><Checkbox checked={open.length > 0 && chosen.length === open.length} disabled={!open.length || working} aria-label={t("agent.batch.includeAll")} onChange={(event) => setExcluded(event.target.checked ? [] : open.map((row) => row.id))} /></th><th className={cn(!wrap && "w-2/5")}>{t("agent.batch.to")}</th><th>{t("agent.batch.subject")}</th>{showActions && <th className="w-20" />}</tr></thead>
					<tbody>
						{rows.map((row) => <tr key={row.id} className="cursor-pointer hover:bg-surface-muted" onClick={() => setEditingId(row.id)}>
							<td onClick={(event) => event.stopPropagation()}><Checkbox checked={isOpenBatchEmail(row) && !cancelled && !excluded.includes(row.id)} disabled={!isOpenBatchEmail(row) || cancelled || working} aria-label={t("agent.batch.include", { to: row.to })} onChange={(event) => setExcluded((current) => event.target.checked ? current.filter((id) => id !== row.id) : [...current, row.id])} /></td>
							<td className={wrap ? "break-all" : "truncate"}>{row.name ? `${row.name} · ${row.to}` : row.to}</td>
							<td className={wrap ? "break-words" : "truncate"}>{row.subject}{row.status !== "pending" && <span className={cn("block", wrap ? "break-words" : "truncate", row.status === "failed" ? "text-danger" : "text-fg-muted")}>{row.status === "failed" ? row.error : t(`agent.batch.status.${row.status}`)}</span>}</td>
							{showActions && <td className="whitespace-nowrap text-right" onClick={(event) => event.stopPropagation()}><Button type="button" variant="ghost" size="sm" disabled={working} onClick={() => setEditingId(row.id)}>{t(isOpenBatchEmail(row) && !cancelled ? "agent.batch.edit" : "agent.batch.view")}</Button></td>}
						</tr>)}
					</tbody>
				</table>
			</div>
		</div>
		{batch.skipped.length > 0 && <p className="break-words text-warning">{t("agent.batch.skipped", { list: batch.skipped.join(", ") })}</p>}
		{error && <p role="alert" className="break-words text-danger">{error}</p>}
		{cancelled ? <p className="text-fg-muted">{t("agent.batch.cancelled")}</p> : open.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2">
			<Button type="button" variant="ghost" disabled={working || !recordId} onClick={() => void run("cancel")}>{t("agent.batch.cancel")}</Button>
			<div className="flex flex-wrap items-center gap-2">
				<Button type="button" variant="outline" className="px-8" disabled={working || !recordId || !chosen.length} onClick={() => void run("draft")}>{t("agent.batch.saveDrafts")}</Button>
				<Button type="button" className="px-8" disabled={working || !recordId || !chosen.length} onClick={() => void run("send")}>{working ? t("agent.activity.approving") : t("agent.batch.send", { count: chosen.length })}</Button>
			</div>
		</div>}
		{editing && <EmailBatchEditor email={editing} editable={isOpenBatchEmail(editing) && !cancelled} onChange={(next) => setEdits((current) => ({ ...current, [next.id]: next }))} onClose={() => setEditingId(null)} />}
	</div>;
}

function EmailBatchEditor({ email, editable, onChange, onClose }: EmailBatchEditorProps) {
	const { t } = useLanguage();
	return <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
		<DialogContent>
			<DialogHeader><DialogTitle>{t(editable ? "agent.batch.editTitle" : "agent.batch.viewTitle")}</DialogTitle></DialogHeader>
			<div className="space-y-3">
				<Field label={t("agent.batch.to")} htmlFor="batch-email-to"><Input id="batch-email-to" type="email" readOnly={!editable} value={email.to} onChange={(event) => onChange({ ...email, to: event.target.value })} /></Field>
				<Field label={t("agent.batch.subject")} htmlFor="batch-email-subject"><Input id="batch-email-subject" readOnly={!editable} maxLength={500} value={email.subject} onChange={(event) => onChange({ ...email, subject: event.target.value })} /></Field>
				<Field label={t("agent.batch.body")} htmlFor="batch-email-body"><Textarea id="batch-email-body" className="min-h-60" readOnly={!editable} maxLength={10_000} value={email.body} onChange={(event) => onChange({ ...email, body: event.target.value })} /></Field>
				<div className="flex justify-end"><Button type="button" size="sm" onClick={onClose}>{t("agent.batch.done")}</Button></div>
			</div>
		</DialogContent>
	</Dialog>;
}
