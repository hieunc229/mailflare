"use client";

import { useState, type FormEvent } from "react";
import { Trash2 } from "@mailflare/plugin-sdk/host/components/icons";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import { Button, Checkbox, confirmDestructive, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, IconButton, Input, Label } from "@mailflare/plugin-sdk/host/design-system";
import { authFetch } from "@mailflare/plugin-sdk/host/lib/auth/client";
import { invalidateFolderCache } from "@mailflare/plugin-sdk/host/lib/folders/client";
import { folderColorKeys } from "@mailflare/plugin-sdk/host/lib/folders/color-keys";
import { DEFAULT_FOLDER_COLOR, FOLDER_COLOR_OPTIONS } from "@mailflare/plugin-sdk/host/lib/folders/colors";
import type { FolderColor } from "@mailflare/plugin-sdk/host/lib/folders/types";
import { deleteLabel, setConversationLabel, useConversationLabels } from "../../lib/labels/client";
import type { LabelChip } from "@mailflare/plugin-sdk/host/lib/labels/types";
import { useMailboxFolders } from "../messages/use-mailbox-folders";
import { LabelChips } from "./label-chips";

/**
 * Ticks the mailbox's labels on or off for the conversation of `messageId`.
 * Nothing moves. A label created here is put on the conversation straight away.
 */
export function MessageLabelsDialog({ messageId, mailboxId, open, onOpenChange }: { messageId: string; mailboxId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
	const { t } = useLanguage();
	const mailboxLabels = useMailboxFolders(open ? mailboxId : undefined);
	const { labels: applied, setLabels } = useConversationLabels(messageId, open);
	const [pending, setPending] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [name, setName] = useState("");
	const [color, setColor] = useState<FolderColor>(DEFAULT_FOLDER_COLOR);
	const [creating, setCreating] = useState(false);
	const appliedIds = new Set(applied.map((label) => label.id));

	async function toggle(labelId: string, next: boolean) {
		setPending(labelId);
		setError(null);
		try {
			setLabels(await setConversationLabel(messageId, labelId, next));
		} catch (nextError) {
			setError(nextError instanceof Error ? nextError.message : t("label.changeFailed"));
		} finally {
			setPending(null);
		}
	}

	async function remove(labelId: string, labelName: string) {
		if (!await confirmDestructive(t("label.deleteConfirm", { name: labelName }))) return;
		setError(null);
		try {
			await deleteLabel(labelId);
		} catch (nextError) {
			setError(nextError instanceof Error ? nextError.message : t("label.changeFailed"));
		}
	}

	async function create(event: FormEvent) {
		event.preventDefault();
		const trimmed = name.trim();
		if (!trimmed) return;
		setCreating(true);
		setError(null);
		try {
			const response = await authFetch("/api/folders", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ mailboxId, name: trimmed, color }),
			});
			const body = (await response.json().catch(() => null)) as { id?: string; error?: unknown } | null;
			if (!response.ok || !body?.id) {
				setError(typeof body?.error === "string" ? body.error : t("navigation.createFolderFailed"));
				return;
			}
			invalidateFolderCache();
			window.dispatchEvent(new Event("mailflare:folders-changed"));
			setName("");
			setColor(DEFAULT_FOLDER_COLOR);
			const created: LabelChip = { id: body.id, name: trimmed, color };
			setLabels(await setConversationLabel(messageId, created.id, true));
		} catch (nextError) {
			setError(nextError instanceof Error ? nextError.message : t("label.changeFailed"));
		} finally {
			setCreating(false);
		}
	}

	return (
		<Dialog open={open} onOpenChange={(next) => { onOpenChange(next); if (!next) setError(null); }}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{t("navigation.folders")}</DialogTitle>
					<DialogDescription>{t("label.description")}</DialogDescription>
				</DialogHeader>
				{mailboxLabels.length > 0 ? (
					<ul className="space-y-1">
						{mailboxLabels.map((label) => (
							<li key={label.id} className="group flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-surface-muted">
								<Checkbox
									id={`label-${messageId}-${label.id}`}
									checked={appliedIds.has(label.id)}
									disabled={pending !== null}
									onChange={(event) => void toggle(label.id, event.target.checked)}
								/>
								<label htmlFor={`label-${messageId}-${label.id}`} className="min-w-0 flex-1 cursor-pointer">
									<LabelChips labels={[label]} />
								</label>
								<IconButton
									className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
									aria-label={`${t("label.delete")}: ${label.name}`}
									title={t("label.delete")}
									onClick={() => void remove(label.id, label.name)}
								>
									<Trash2 className="h-4 w-4" />
								</IconButton>
							</li>
						))}
					</ul>
				) : (
					<p className="text-sm text-fg-muted">{t("navigation.noFolders")}</p>
				)}
				{error && <p role="alert" className="text-sm text-danger">{error}</p>}
				<form onSubmit={(event) => void create(event)} className="space-y-3 border-t border-line pt-4">
					<div className="space-y-2">
						<Label htmlFor={`new-label-${messageId}`}>{t("navigation.folderName")}</Label>
						<Input
							id={`new-label-${messageId}`}
							value={name}
							onChange={(event) => setName(event.target.value)}
							placeholder={t("navigation.folderExample")}
						/>
					</div>
					<div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("navigation.folderColor")}>
						{FOLDER_COLOR_OPTIONS.map((option) => (
							<Button
								key={option.value}
								type="button"
								size="icon"
								variant="ghost"
								role="radio"
								aria-checked={color === option.value}
								aria-label={t(folderColorKeys[option.value])}
								title={t(folderColorKeys[option.value])}
								onClick={() => setColor(option.value)}
								className={color === option.value ? "ring-2 ring-line-strong ring-offset-2" : ""}
								style={{ backgroundColor: option.value }}
							/>
						))}
					</div>
					<Button type="submit" disabled={creating || !name.trim()}>
						{t(creating ? "navigation.creating" : "navigation.createFolder")}
					</Button>
				</form>
			</DialogContent>
		</Dialog>
	);
}
