"use client";

import { Archive, ArchiveRestore, ChevronDown, FolderInput, Inbox, Mail, MailOpen, MoreVertical, ShieldAlert, ShieldCheck, Tag, Trash2, Undo2, X } from "@mailflare/plugin-sdk/host/components/icons";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger, Toolbar, ToolbarButton, Tooltip } from "@mailflare/plugin-sdk/host/design-system";
import { useSelectedMailbox } from "@mailflare/plugin-sdk/host/components/mailbox-provider";
import { useMailboxFolders } from "./use-mailbox-folders";
import { supportsPermanentDelete } from "@mailflare/plugin-sdk/host/lib/messages/permanent-delete-utils";
import type { BulkMessageAction } from "@mailflare/plugin-sdk/host/app/api/messages/bulk/types";
import type { BulkMessageToolbarProps } from "@mailflare/plugin-sdk/host/components/messages/types";

export function BulkMessageToolbar({
	selectedCount,
	hasUnreadSelection,
	hideSelectedCount = false,
	onAction,
	onClearSelection,
	pending,
	folder,
}: BulkMessageToolbarProps) {
	const { t } = useLanguage();
	// In archived, spam and trash the usual button would be a no-op, so it becomes the way back to the inbox.
	const archive = folder === "archived"
		? { action: "inbox", label: t("common.unarchive"), Icon: ArchiveRestore }
		: { action: "archive", label: t("common.archive"), Icon: Archive };
	const spam = folder === "spam"
		? { action: "inbox", label: t("common.notSpam"), Icon: ShieldCheck }
		: { action: "spam", label: t("common.reportSpam"), Icon: ShieldAlert };
	const trash = folder === "trash"
		? { action: "inbox", label: t("common.restore"), Icon: Undo2 }
		: { action: "trash", label: t("common.delete"), Icon: Trash2 };
	// Trash and Spam also offer the irreversible delete; the page confirms before running it.
	const canDeleteForever = supportsPermanentDelete(folder);
	const moveOptions = [
		{ value: "inbox", label: t("navigation.inbox"), Icon: Inbox, hidden: folder === "inbox" || folder === "promotions" },
		{ value: "archive", label: t("navigation.archived"), Icon: Archive, hidden: folder === "archived" },
		{ value: "spam", label: t("navigation.spam"), Icon: ShieldAlert, hidden: folder === "spam" },
		{ value: "trash", label: t("navigation.trash"), Icon: Trash2, hidden: folder === "trash" },
	].filter((option) => !option.hidden);
	const { selectedMailbox } = useSelectedMailbox();
	const folders = useMailboxFolders(selectedMailbox?.id);
	return (
		<Toolbar aria-label={t("toolbar.messageActions")} className="w-full">
			{!hideSelectedCount && (
				<span className="mr-2 text-sm font-medium text-fg">
					{t("common.selectedCount", { count: selectedCount })}
				</span>
			)}
			<span className="flex-1 md:hidden" />
			<ToolbarButton label={archive.label} tooltipClassName="max-md:hidden" icon={<archive.Icon className="h-4 w-4" />} onClick={() => onAction(archive.action as BulkMessageAction)} disabled={pending} />
			<ToolbarButton label={spam.label} tooltipClassName="max-md:hidden" icon={<spam.Icon className="h-4 w-4" />} onClick={() => onAction(spam.action as BulkMessageAction)} disabled={pending} />
			<ToolbarButton label={trash.label} icon={<trash.Icon className="h-4 w-4" />} onClick={() => onAction(trash.action as BulkMessageAction)} disabled={pending} />
			{canDeleteForever && (
				<ToolbarButton label={t("common.deleteForever")} destructive icon={<Trash2 className="h-4 w-4" />} onClick={() => onAction("delete")} disabled={pending} />
			)}
			<ToolbarButton
				label={hasUnreadSelection ? t("common.markRead") : t("common.markUnread")}
				icon={hasUnreadSelection ? <MailOpen className="h-4 w-4" /> : <Mail className="h-4 w-4" />}
				onClick={() => onAction(hasUnreadSelection ? "read" : "unread")}
				disabled={pending}
			/>
			<span className="flex-1 max-md:hidden" />
			<DropdownMenu>
				<Tooltip label={t("common.moveSelected")} className="max-md:hidden">
					<DropdownMenuTrigger asChild>
						<Button variant="ghost" size="sm" className="max-md:hidden gap-1.5 bg-surface text-xs font-medium text-fg-body" disabled={pending}>
							<FolderInput className="h-4 w-4" />
							{t("common.moveTo")}
							<ChevronDown className="h-3.5 w-3.5 text-fg-muted" />
						</Button>
					</DropdownMenuTrigger>
				</Tooltip>
				<DropdownMenuContent variant="raised" sideOffset={4} className="w-56">
					{moveOptions.map(({ value, label, Icon }) => (
						<DropdownMenuItem key={value} icon={<Icon className="h-4 w-4" />} onSelect={() => onAction(value as BulkMessageAction)}>{label}</DropdownMenuItem>
					))}
					{folders.length > 0 && (
						<>
							<DropdownMenuSeparator />
							<DropdownMenuLabel>{t("navigation.folders")}</DropdownMenuLabel>
							{folders.map((item) => (
								<DropdownMenuItem key={item.id} icon={<Tag className="h-4 w-4" style={{ color: item.color }} />} onSelect={() => onAction("folder", item.id)}>
									<span className="block truncate">{item.name}</span>
								</DropdownMenuItem>
							))}
						</>
					)}
				</DropdownMenuContent>
			</DropdownMenu>
			<ToolbarButton label={t("common.clearSelection")} tooltipClassName="max-md:hidden" icon={<X className="h-4 w-4" />} onClick={onClearSelection} disabled={pending} />
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<ToolbarButton label={t("common.moreActions")} tooltipClassName="md:hidden" className="md:hidden" icon={<MoreVertical className="h-4 w-4" />} disabled={pending} />
				</DropdownMenuTrigger>
				<DropdownMenuContent variant="raised" sideOffset={4} className="min-w-44 md:hidden">
					<DropdownMenuItem icon={<archive.Icon className="h-4 w-4" />} onSelect={() => onAction(archive.action as BulkMessageAction)}>{archive.label}</DropdownMenuItem>
					<DropdownMenuItem icon={<spam.Icon className="h-4 w-4" />} onSelect={() => onAction(spam.action as BulkMessageAction)}>{spam.label}</DropdownMenuItem>
					{canDeleteForever && (
						<DropdownMenuItem destructive icon={<Trash2 className="h-4 w-4" />} onSelect={() => onAction("delete")}>{t("common.deleteForever")}</DropdownMenuItem>
					)}
					<DropdownMenuSeparator />
					<DropdownMenuItem icon={<X className="h-4 w-4" />} onSelect={onClearSelection}>{t("common.clearSelection")}</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
		</Toolbar>
	);
}
