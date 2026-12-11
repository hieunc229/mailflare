"use client";

import { createElement, useCallback, useMemo, useState } from "react";
import { confirmDestructive, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, Toolbar, ToolbarOverflow, type ToolbarAction } from "@mailflare/plugin-sdk/host/design-system";
import { usePathname, useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Ban, BellOff, Clock, FileCode2, Inbox, Note, ShieldAlert, ShieldCheck, Tag, Trash2 } from "@mailflare/plugin-sdk/host/components/icons";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import { useSelectedMailbox } from "@mailflare/plugin-sdk/host/components/mailbox-provider";
import { useMessageCounts } from "@mailflare/plugin-sdk/host/hooks/use-message-counts";
import { moveMessagesToCategory } from "../../lib/promotions/move-client";
import { canMoveCategory, moveLeavesFolder, moveTargetFor, readerFolderOf } from "@mailflare/plugin-sdk/host/lib/promotions/move-utils";
import { useCompose } from "@mailflare/plugin-sdk/host/components/compose/compose-context";
import { MessageSourceDialog } from "../messages/message-source-dialog";
import { useMessageListVisibility } from "../messages/message-list-visibility";
import { useAutoAdvance } from "../messages/message-detail-navigation";
import { useConversationNotes } from "../messages/conversation-notes-context";
import { MessageSnoozeDialog } from "./message-snooze-dialog";
import { MessageLabelsDialog } from "../labels/message-labels-dialog";
import { requestUnsubscribe } from "@mailflare/plugin-sdk/host/components/messages/unsubscribe-button-utils";
import { useHotkeys, useShortcuts } from "@mailflare/plugin-sdk/host/components/shortcuts";
import type { BulkMessageAction } from "@mailflare/plugin-sdk/host/app/api/messages/bulk/types";
import type { MessageActionsProps } from "@mailflare/plugin-sdk/host/components/message-actions/types";
import { useReplyActions } from "./use-reply-actions";
import { getPermanentDeleteConfirmText, PartialDeleteError, supportsPermanentDelete } from "@mailflare/plugin-sdk/host/lib/messages/permanent-delete-utils";
import {
	confirmTrashWithoutUnsubscribe,
	blockMessageContact,
	canBlockSenderDomain,
	getBlockErrorKey,
	getSenderDomain,
	createTrashSenderRule,
	getMessageActionRedirect,
	getMessageBackHref,
	getMoveMessageActions,
	openUnsubscribeUrl,
	runSingleMessageAction,
} from "@mailflare/plugin-sdk/host/components/message-actions/utils";

export function MessageActions({
	messageId,
	mailboxId,
	senderAddress,
	direction,
	status,
	read,
	unsubscribeUrl,
	subject,
	bodyText,
	ownAddress,
	ownAddresses = [],
	message,
	messageMeta,
	bodyHtml,
	category,
	senderKey,
}: MessageActionsProps) {
	const { t } = useLanguage();
	const router = useRouter();
	const { showNotice } = useCompose();
	const { backHref: listHref } = useMessageListVisibility();
	const { shortcutsEnabled } = useShortcuts();
	const autoAdvance = useAutoAdvance(messageId);
	const notes = useConversationNotes();
	const pathname = usePathname();
	const { selectedMailbox, mailboxes } = useSelectedMailbox();
	const { counts } = useMessageCounts(selectedMailbox?.id);
	const [pendingAction, setPendingAction] = useState<
		BulkMessageAction | "unsubscribe" | "block" | "category" | null
	>(null);
	const [error, setError] = useState<string | null>(null);
	const [sourceOpen, setSourceOpen] = useState(false);
	const [snoozeOpen, setSnoozeOpen] = useState(false);
	const [labelsOpen, setLabelsOpen] = useState(false);

	const runAction = useCallback(async (action: BulkMessageAction, options: { undo?: boolean } = {}) => {
		setPendingAction(action);
		setError(null);
		try {
			await runSingleMessageAction(messageId, action, options);
			const redirect = getMessageActionRedirect(action, listHref);
			if (redirect) router.push(autoAdvance() ?? redirect);
			router.refresh();
		} catch {
			setError(t("actions.error.update"));
		} finally {
			setPendingAction(null);
		}
	}, [messageId, listHref, router, t, autoAdvance]);

	// In Trash and Spam the delete button removes the message for good instead of
	// being a no-op, after the user confirms.
	const canDeleteForever = supportsPermanentDelete(status);
	const deleteForever = useCallback(async () => {
		if (!await confirmDestructive(getPermanentDeleteConfirmText(1, t))) return;
		setPendingAction("delete");
		setError(null);
		try {
			await runSingleMessageAction(messageId, "delete");
			router.push(autoAdvance() ?? getMessageBackHref(direction, status));
			router.refresh();
		} catch (deleteError) {
			setError(deleteError instanceof PartialDeleteError ? t("actions.error.deleteSkipped") : t("actions.error.delete"));
			setPendingAction(null);
		}
	}, [messageId, direction, status, router, t, autoAdvance]);
	const onTrashClick = () => (canDeleteForever ? void deleteForever() : void runAction("trash"));
	const trashLabel = canDeleteForever ? t("common.deleteForever") : t("actions.moveToTrash");

	const { handleReply, pending: replyPending, error: replyError } = useReplyActions({
		mailboxId, senderAddress, direction, subject, bodyText, bodyHtml, ownAddress, ownAddresses, message, messageMeta,
	});

	const shortcuts = useMemo(
		() => [
			{
				key: "e",
				label: t("shortcut.archiveMessage"),
				category: "Actions" as const,
				action: () => {
					if (status !== "archived") void runAction("archive");
				},
			},
			{
				key: "y",
				label: t("shortcut.archiveMessage"),
				category: "Actions" as const,
				action: () => {
					if (status !== "archived") void runAction("archive");
				},
			},
			{
				key: "#",
				label: t("shortcut.moveToTrash"),
				category: "Actions" as const,
				action: () => {
					if (status !== "trash") void runAction("trash");
				},
			},
			{
				key: "r",
				label: t("shortcut.replyToMessage"),
				category: "Composing" as const,
				action: () => void handleReply("reply"),
			},
			{
				key: "!",
				label: t("shortcut.reportSpam"),
				category: "Actions" as const,
				action: () => {
					if (status !== "spam" && direction === "inbound") void runAction("spam");
				},
			},
			{
				key: "u",
				label: t("shortcut.backToList"),
				category: "Navigation" as const,
				action: () => router.back(),
			},
		],
		[status, direction, runAction, handleReply, router, t]
	);

	useHotkeys(shortcuts, { enabled: shortcutsEnabled });

	async function onUnsubscribe() {
		setError(null);
		if (unsubscribeUrl) {
			setPendingAction("unsubscribe");
			try {
				const result = await requestUnsubscribe(messageId);
				if (result.method === "link") {
					openUnsubscribeUrl(result.url);
					showNotice(t("actions.unsubscribeLinkOpened"));
				} else if (result.method === "mailto") {
					showNotice(t("actions.unsubscribeEmailSent"));
				} else {
					showNotice(t("actions.unsubscribed"));
				}
			} catch {
				openUnsubscribeUrl(unsubscribeUrl);
			} finally {
				setPendingAction(null);
			}
			return;
		}

		if (!await confirmTrashWithoutUnsubscribe()) return;
		setPendingAction("unsubscribe");
		if (!mailboxId) {
			setError(t("actions.error.trashRule"));
			setPendingAction(null);
			return;
		}

		try {
			await createTrashSenderRule({ mailboxId, senderAddress });
			await runAction("trash", { undo: false });
		} catch {
			setError(t("actions.error.trashRule"));
			setPendingAction(null);
		}
	}

	async function onBlockContact() {
		setError(null);
		if (!mailboxId) {
			setError(t("message.error.block"));
			return;
		}

		setPendingAction("block");
		try {
			await blockMessageContact({ mailboxId, senderAddress });
			await runSingleMessageAction(messageId, "trash", { undo: false });
			router.push(autoAdvance() ?? listHref);
			router.refresh();
		} catch (blockError) {
			setError(blockError instanceof Error ? blockError.message : t("message.error.block"));
		} finally {
			setPendingAction(null);
		}
	}

	async function onBlockDomain() {
		setError(null);
		const domain = getSenderDomain(senderAddress);
		if (!mailboxId || !domain) {
			setError(t("message.error.block"));
			return;
		}
		if (!await confirmDestructive(t("message.blockDomainConfirm", { domain }))) return;

		setPendingAction("block");
		try {
			await blockMessageContact({ mailboxId, senderAddress, scope: "domain" });
			await runSingleMessageAction(messageId, "trash", { undo: false });
			router.push(autoAdvance() ?? listHref);
			router.refresh();
		} catch (blockError) {
			setError(t(getBlockErrorKey(blockError)));
		} finally {
			setPendingAction(null);
		}
	}

	async function onUnsubscribeDeleteAll() {
		setError(null);
		setPendingAction("unsubscribe");
		try {
			const preview = await requestUnsubscribe(messageId, { action: "unsubscribe_and_trash", previewOnly: true });
			const count = "preview" in preview ? preview.preview.count : 0;
			if (!await confirmDestructive(t("actions.unsubscribeDeleteConfirm", { count }))) return;
			const result = await requestUnsubscribe(messageId, { action: "unsubscribe_and_trash" });
			if (result.method === "link") openUnsubscribeUrl(result.url);
			showNotice(t("actions.unsubscribeTrashDone", { count: result.trashedCount ?? 0 }));
			router.refresh();
		} catch {
			setError(t("actions.unsubscribeFailed"));
		} finally {
			setPendingAction(null);
		}
	}

	// "Move to Promotions / Inbox" exists only where Promotions is on and the user has full access; off mailboxes see no change.
	const promotionMode = mailboxId ? counts.promotionModes?.[mailboxId] : undefined;
	const readerFolder = readerFolderOf(pathname);
	const canMoveToCategory = !!mailboxId && readerFolder !== "other" && canMoveCategory({
		mode: promotionMode,
		permission: mailboxes.find((mailbox) => mailbox.id === mailboxId)?.permission,
		direction,
		status,
	});
	const categoryTarget = moveTargetFor(category);
	async function onMoveCategory() {
		setPendingAction("category");
		setError(null);
		try {
			const summary = await moveMessagesToCategory({ messageIds: [messageId], target: categoryTarget, mailboxId, senderAddress: senderKey });
			if (summary.moved === 0) return;
			if (moveLeavesFolder(readerFolder, categoryTarget, promotionMode)) router.push(autoAdvance() ?? listHref);
			router.refresh();
		} finally {
			setPendingAction(null);
		}
	}

	const disabled = pendingAction !== null || replyPending;
	const markAction: BulkMessageAction = read ? "unread" : "read";
	const moveActions = getMoveMessageActions(status, direction);

	// The row keeps a priority order and lets the width decide where the menu
	// starts: whatever does not fit is rendered in the overflow menu instead.
	const inlineActions: ToolbarAction[] = [];
	const archiveAction = status === "archived"
		? direction === "inbound"
			? { action: "inbox" as const, label: t("common.unarchive"), Icon: ArchiveRestore }
			: null
		: { action: "archive" as const, label: t("common.archive"), Icon: Archive };
	if (archiveAction) {
		inlineActions.push({
			id: archiveAction.action === "inbox" ? "unarchive" : "archive",
			label: archiveAction.label,
			hint: archiveAction.action === "archive" ? t("actions.archiveHint") : undefined,
			icon: <archiveAction.Icon size={toolbarIconSize} />,
			onSelect: () => void runAction(archiveAction.action),
			group: "primary",
		});
	}
	if (direction === "inbound") {
		inlineActions.push(status === "spam"
			? {
				id: "notSpam",
				label: t("common.notSpam"),
				icon: <ShieldCheck size={toolbarIconSize} />,
				onSelect: () => void runAction("inbox"),
				group: "primary",
			}
			: {
				id: "spam",
				label: t("common.reportSpam"),
				hint: t("actions.reportSpamHint"),
				icon: <ShieldAlert size={toolbarIconSize} />,
				onSelect: () => void runAction("spam"),
				group: "primary",
			});
	}
	inlineActions.push({
		id: canDeleteForever ? "deleteForever" : "trash",
		label: trashLabel,
		hint: canDeleteForever ? undefined : t("actions.moveToTrashHint"),
		icon: <Trash2 size={toolbarIconSize} />,
		onSelect: onTrashClick,
		group: "primary",
		destructive: canDeleteForever,
	});
	if (mailboxId) {
		inlineActions.push({
			id: "labels",
			label: t("navigation.folders"),
			icon: <Tag size={toolbarIconSize} />,
			onSelect: () => setLabelsOpen(true),
			group: "secondary",
		});
	}
	if (notes) {
		const noteCount = notes.notes.length;
		inlineActions.push({
			id: "notes",
			label: noteCount > 0 ? t("note.count", { count: noteCount }) : t("note.add"),
			icon: <Note size={toolbarIconSize} />,
			count: noteCount,
			onSelect: () => (notes.open ? notes.setOpen(false) : notes.startNote()),
			group: "secondary",
		});
	}

	return (
		<Toolbar aria-label={t("toolbar.messageActions")} className="ml-4.5 flex-1 text-fg">
			{(error ?? replyError) && <span role="alert" className="text-xs text-danger">{error ?? replyError}</span>}
			<ToolbarOverflow
				// Hints name keyboard shortcuts, so they show only while shortcuts are on.
				actions={inlineActions.map((action) => ({ ...action, hint: shortcutsEnabled ? action.hint : undefined }))}
				moreLabel={t("common.moreActions")}
				disabled={disabled}
			>
				{direction === "inbound" && status === "received" && (
					<DropdownMenuItem icon={<Clock size={iconSize} />} onSelect={() => setSnoozeOpen(true)}>
						{t("common.snooze")}
					</DropdownMenuItem>
				)}
				{canMoveToCategory && (
					<DropdownMenuItem
						icon={categoryTarget === "inbox" ? <Inbox size={iconSize} /> : <Tag size={iconSize} />}
						onSelect={() => void onMoveCategory()}
					>
						{categoryTarget === "inbox" ? t("promotions.move.toInbox") : t("promotions.move.toPromotions")}
					</DropdownMenuItem>
				)}
				{direction === "inbound" && (
					<>
						<DropdownMenuItem
							icon={<BellOff size={iconSize} />}
							disabled={!unsubscribeUrl && status === "trash"}
							onSelect={() => void onUnsubscribe()}
						>
							{t("actions.unsubscribe")}
						</DropdownMenuItem>
						{unsubscribeUrl && (
							<DropdownMenuItem
								icon={<Ban size={iconSize} />}
								disabled={status === "trash" || status === "spam"}
								onSelect={() => void onUnsubscribeDeleteAll()}
							>
								{t("actions.unsubscribeDeleteAll")}
							</DropdownMenuItem>
						)}
						<DropdownMenuItem icon={<Ban size={iconSize} />} onSelect={() => void onBlockContact()}>
							{t("message.blockContact")}
						</DropdownMenuItem>
						{canBlockSenderDomain(senderAddress) && (
							<DropdownMenuItem icon={<Ban size={iconSize} />} onSelect={() => void onBlockDomain()}>
								{t("message.blockDomain")}
							</DropdownMenuItem>
						)}
						<DropdownMenuSeparator />
					</>
				)}
				<DropdownMenuItem icon={<FileCode2 size={iconSize} />} onSelect={() => setSourceOpen(true)}>
					{t("message.showOriginal")}
				</DropdownMenuItem>
				<DropdownMenuSeparator />
				<DropdownMenuLabel>{t("common.moveTo")}</DropdownMenuLabel>
				{moveActions.map((item) => (
					<DropdownMenuItem
						key={item.action}
						icon={createElement(item.icon, { size: iconSize })}
						onSelect={() => void runAction(item.action)}
					>
						{t(item.labelKey)}
					</DropdownMenuItem>
				))}
			</ToolbarOverflow>

			<MessageSourceDialog messageId={messageId} open={sourceOpen} onOpenChange={setSourceOpen} />
			<MessageSnoozeDialog messageId={messageId} open={snoozeOpen} onOpenChange={setSnoozeOpen} />
			{mailboxId && <MessageLabelsDialog messageId={messageId} mailboxId={mailboxId} open={labelsOpen} onOpenChange={setLabelsOpen} />}
		</Toolbar>
	);
}

const iconSize = 16;
const toolbarIconSize = 18;
