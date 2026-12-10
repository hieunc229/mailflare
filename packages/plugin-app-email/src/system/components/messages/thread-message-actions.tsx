"use client";

import { createElement, useState } from "react";
import { Ban, FileCode2, Forward, Mail, MailOpen, MoreVertical, Note, Reply, ReplyAll, Star } from "@mailflare/plugin-sdk/host/components/icons";
import { useCompose } from "@mailflare/plugin-sdk/host/components/compose/compose-context";
import { MessageSourceDialog } from "./message-source-dialog";
import { getOwnAddressForMessage } from "../../lib/email/reader/utils";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import { confirmDestructive, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Toolbar, ToolbarButton } from "@mailflare/plugin-sdk/host/design-system";
import {
	blockMessageContact,
	prepareForwardDraft,
	prepareReplyDraft,
	getMoveMessageActions,
	getReplyRecipients,
	canBlockSenderDomain,
	getBlockErrorKey,
	getSenderDomain,
	getReplyThreading,
	hasAdditionalRecipients,
	runSingleMessageAction,
} from "@mailflare/plugin-sdk/host/components/message-actions/utils";
import { toggleMessageStar } from "./message-list-row-actions-utils";
import { useConversationNotes } from "./conversation-notes-context";
import type { ThreadMessageActionsProps } from "./thread-message-actions-types";
import type { ReplyMode } from "@mailflare/plugin-sdk/host/components/message-actions/types";

export function ThreadMessageActions({
	message,
	mailboxId,
	ownAddress,
	ownAddresses = [],
	starOnly = false,
}: ThreadMessageActionsProps) {
	const { t } = useLanguage();
	const { openPreparedDraft } = useCompose();
	const notes = useConversationNotes();
	const noteCount = notes?.notes.filter((note) => note.messageId === message.id).length ?? 0;
	const [starred, setStarred] = useState(message.starred);
	const [sourceOpen, setSourceOpen] = useState(false);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const canReplyAll = hasAdditionalRecipients(message, ownAddresses);
	const moveActions = getMoveMessageActions(message.status, message.direction);
	const replyFromAddress = ownAddresses.length > 0
		? getOwnAddressForMessage(message, ownAddresses)
		: ownAddress;

	const [prevStarred, setPrevStarred] = useState(message.starred);
	if (message.starred !== prevStarred) {
		setPrevStarred(message.starred);
		setStarred(message.starred);
	}

	async function onToggleStar() {
		setPending(true);
		setError(null);
		try {
			setStarred((await toggleMessageStar(message.id, !starred)).starred);
		} catch (nextError) {
			setError(nextError instanceof Error ? nextError.message : t("message.error.star"));
		} finally {
			setPending(false);
		}
	}

	function onReply(mode: ReplyMode) {
		setError(null);
		try {
			const prepared = prepareReplyDraft({
				mailboxId,
				senderAddress: message.fromAddr,
				ownAddress: replyFromAddress,
				subject: message.subject,
				bodyText: message.textBody,
				bodyHtml: message.htmlBody,
				sentAt: message.createdAt,
				recipients: getReplyRecipients(message, ownAddresses, mode),
				threading: getReplyThreading(message),
			});
			setPending(true);
			void prepared.created.catch(() => {}).finally(() => setPending(false));
			openPreparedDraft(prepared);
		} catch (nextError) {
			setError(nextError instanceof Error ? nextError.message : t("message.error.reply"));
		}
	}

	function onForward() {
		setError(null);
		try {
			const prepared = prepareForwardDraft({
				mailboxId,
				ownAddress: replyFromAddress,
				message,
				bodyText: message.textBody,
				bodyHtml: message.htmlBody,
			});
			setPending(true);
			void prepared.created.catch(() => {}).finally(() => setPending(false));
			openPreparedDraft(prepared);
		} catch (nextError) {
			setError(nextError instanceof Error ? nextError.message : t("message.error.forward"));
		}
	}

	async function onMessageAction(action: Parameters<typeof runSingleMessageAction>[1]) {
		setPending(true);
		setError(null);
		try {
			await runSingleMessageAction(message.id, action);
		} catch (nextError) {
			setError(nextError instanceof Error ? nextError.message : t("message.error.update"));
		} finally {
			setPending(false);
		}
	}

	async function onBlock() {
		if (!mailboxId) return;
		setPending(true);
		setError(null);
		try {
			await blockMessageContact({ mailboxId, senderAddress: message.fromAddr });
			await runSingleMessageAction(message.id, "trash", { undo: false });
		} catch (nextError) {
			setError(nextError instanceof Error ? nextError.message : t("message.error.block"));
		} finally {
			setPending(false);
		}
	}

	async function onBlockDomain() {
		const domain = getSenderDomain(message.fromAddr);
		if (!mailboxId || !domain) return;
		if (!await confirmDestructive(t("message.blockDomainConfirm", { domain }))) return;
		setPending(true);
		setError(null);
		try {
			await blockMessageContact({ mailboxId, senderAddress: message.fromAddr, scope: "domain" });
			await runSingleMessageAction(message.id, "trash", { undo: false });
		} catch (nextError) {
			setError(t(getBlockErrorKey(nextError)));
		} finally {
			setPending(false);
		}
	}

	return (
		<Toolbar aria-label={t("toolbar.messageActions")} className="gap-0.5">
			{error && <span role="alert" className="mr-1 max-w-32 truncate text-xs text-danger" title={error}>{error}</span>}
			{notes && noteCount > 0 && (
				<ToolbarButton
					label={t("note.count", { count: noteCount })}
					className="w-auto px-2"
					icon={<span className="flex items-center gap-1"><Note className="h-4 w-4" />{noteCount}</span>}
					onClick={() => notes.setOpen(true)}
				/>
			)}
			<ToolbarButton
				label={starred ? t("message.removeStar") : t("message.star")}
				aria-pressed={starred}
				disabled={pending}
				onClick={() => void onToggleStar()}
				icon={<Star weight={starred ? "fill" : undefined} className={starred ? "h-4 w-4 text-amber-400" : "h-4 w-4"} />}
			/>
			{!starOnly && (
				<>
					<ToolbarButton label={t("message.reply")} disabled={pending} onClick={() => void onReply("reply")} icon={<Reply className="h-4 w-4" />} />
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<ToolbarButton label={t("common.moreActions")} disabled={pending} icon={<MoreVertical className="h-4 w-4" />} />
						</DropdownMenuTrigger>
						<DropdownMenuContent variant="raised">
							<DropdownMenuItem icon={<Reply className="h-4 w-4" />} onSelect={() => void onReply("reply")}>
								{t("message.reply")}
							</DropdownMenuItem>
							{canReplyAll && (
								<DropdownMenuItem icon={<ReplyAll className="h-4 w-4" />} onSelect={() => void onReply("replyAll")}>
									{t("message.replyAll")}
								</DropdownMenuItem>
							)}
							<DropdownMenuItem icon={<Forward className="h-4 w-4" />} onSelect={() => void onForward()}>
								{t("message.forward")}
							</DropdownMenuItem>
							<DropdownMenuItem icon={<FileCode2 className="h-4 w-4" />} onSelect={() => setSourceOpen(true)}>
								{t("message.showOriginal")}
							</DropdownMenuItem>
							{notes && (
								<DropdownMenuItem icon={<Note className="h-4 w-4" />} onSelect={() => notes.startNote(message.id)}>
									{t("note.add")}
								</DropdownMenuItem>
							)}
							<DropdownMenuSeparator />
							<DropdownMenuItem
								icon={message.read ? <Mail className="h-4 w-4" /> : <MailOpen className="h-4 w-4" />}
								onSelect={() => void onMessageAction(message.read ? "unread" : "read")}
							>
								{message.read ? t("common.markUnread") : t("common.markRead")}
							</DropdownMenuItem>
							{moveActions.map((item) => (
								<DropdownMenuItem
									key={item.action}
									icon={createElement(item.icon, { size: 16 })}
									onSelect={() => void onMessageAction(item.action)}
								>
									{t(item.labelKey)}
								</DropdownMenuItem>
							))}
							{message.direction === "inbound" && mailboxId && (
								<>
									<DropdownMenuSeparator />
									<DropdownMenuItem icon={<Ban className="h-4 w-4" />} onSelect={() => void onBlock()}>
										{t("message.blockContact")}
									</DropdownMenuItem>
									{canBlockSenderDomain(message.fromAddr) && (
										<DropdownMenuItem icon={<Ban className="h-4 w-4" />} onSelect={() => void onBlockDomain()}>
											{t("message.blockDomain")}
										</DropdownMenuItem>
									)}
								</>
							)}
						</DropdownMenuContent>
					</DropdownMenu>
					<MessageSourceDialog messageId={message.id} open={sourceOpen} onOpenChange={setSourceOpen} />
				</>
			)}
		</Toolbar>
	);
}
