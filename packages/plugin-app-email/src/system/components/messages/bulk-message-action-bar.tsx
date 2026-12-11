"use client";

import { useState } from "react";
import type { BulkMessageAction } from "@mailflare/plugin-sdk/host/app/api/messages/bulk/types";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import { BulkMessageToolbar } from "./bulk-message-toolbar";
import type { BulkMessageActionBarProps } from "@mailflare/plugin-sdk/host/components/messages/types";
import { confirmDestructive } from "@mailflare/plugin-sdk/host/components/ui/confirm-dialog";
import { PartialDeleteError, getPermanentDeleteConfirmText } from "@mailflare/plugin-sdk/host/lib/messages/permanent-delete-utils";
import { runBulkMessageAction } from "@mailflare/plugin-sdk/host/components/messages/utils";

/**
 * Bulk actions for a selection whose messages are listed in the split-view
 * sidebar. It sits above the focused message instead of replacing it.
 */
export function BulkMessageActionBar({
	folder,
	selectedMessages,
	onClearSelection,
}: BulkMessageActionBarProps) {
	const { t } = useLanguage();
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const hasUnreadSelection = selectedMessages.some((message) => !message.read);

	async function runAction(action: BulkMessageAction, folderId?: string) {
		if (selectedMessages.length === 0) return;
		// A conversation row stands for every message of its thread in this folder.
		const ids = selectedMessages.flatMap((message) => message.threadMessageIds ?? [message.id]);
		if (action === "delete" && !await confirmDestructive(getPermanentDeleteConfirmText(ids.length, t))) return;

		setPending(true);
		setError(null);
		try {
			await runBulkMessageAction(
				ids,
				action,
				true,
				folderId,
			);
			onClearSelection();
		} catch (actionError) {
			setError(actionError instanceof PartialDeleteError ? t("actions.error.deleteSkipped") : t("actions.error.update"));
		} finally {
			setPending(false);
		}
	}

	return (
		<div
			role="region"
			aria-label={t("common.selectedCount", { count: selectedMessages.length })}
			className="shrink-0 border-b border-blue-100 bg-blue-50/50 px-3 py-2"
		>
			<div className="min-w-0 overflow-x-auto">
				<BulkMessageToolbar
					selectedCount={selectedMessages.length}
					hasUnreadSelection={hasUnreadSelection}
					onAction={runAction}
					onClearSelection={onClearSelection}
					pending={pending}
					folder={folder}
				/>
			</div>
			{error && <p role="alert" className="mt-1 text-sm font-medium text-red-700">{error}</p>}
		</div>
	);
}
