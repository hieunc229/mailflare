"use client";

import { useCallback, useMemo, useState } from "react";
import { useCompose } from "@/components/compose/compose-context";
import { useLanguage } from "@/components/language-provider";
import type { ReplyActionsInput, ReplyMode } from "./types";
import { createForwardDraft, createReplyDraft, getReplyRecipients, getReplyThreading, hasAdditionalRecipients } from "./utils";

/** Reply, reply all and forward for the open message. */
export function useReplyActions({
	mailboxId,
	senderAddress,
	direction,
	subject,
	bodyText,
	bodyHtml,
	ownAddress,
	ownAddresses = [],
	message,
	messageMeta,
}: ReplyActionsInput) {
	const { t } = useLanguage();
	const { openDraftComposer } = useCompose();
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const replyable = useMemo(() => message ?? {
		direction,
		fromAddr: senderAddress,
		toAddr: "",
		ccAddr: null,
		replyTo: null,
		providerMessageId: null,
		references: null,
		threadId: null,
	}, [message, direction, senderAddress]);
	const canReplyAll = hasAdditionalRecipients(replyable, ownAddresses);
	const canForward = !!message && !!messageMeta;

	const sentAt = messageMeta?.createdAt;
	const handleReply = useCallback(async (mode: ReplyMode) => {
		setPending(true);
		setError(null);
		try {
			const draftId = await createReplyDraft({
				mailboxId,
				senderAddress,
				ownAddress,
				subject,
				bodyText,
				bodyHtml,
				sentAt,
				recipients: getReplyRecipients(replyable, ownAddresses, mode),
				threading: getReplyThreading(replyable),
			});
			openDraftComposer(draftId);
		} catch (replyError) {
			setError(replyError instanceof Error ? replyError.message : t("message.error.reply"));
		} finally {
			setPending(false);
		}
	}, [mailboxId, senderAddress, ownAddress, subject, bodyText, bodyHtml, sentAt, replyable, ownAddresses, openDraftComposer, t]);

	async function handleForward() {
		if (!message || !messageMeta) return;
		setPending(true);
		setError(null);
		try {
			const draftId = await createForwardDraft({
				mailboxId,
				ownAddress,
				message: { ...message, ...messageMeta },
				bodyText,
				bodyHtml,
			});
			openDraftComposer(draftId);
		} catch (forwardError) {
			setError(forwardError instanceof Error ? forwardError.message : t("message.error.forward"));
		} finally {
			setPending(false);
		}
	}

	return { handleReply, handleForward, canReplyAll, canForward, pending, error };
}
