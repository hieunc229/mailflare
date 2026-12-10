"use client";

import { useCallback, useMemo, useState } from "react";
import { useCompose } from "@mailflare/plugin-sdk/host/components/compose/compose-context";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import type { ReplyActionsInput, ReplyMode } from "@mailflare/plugin-sdk/host/components/message-actions/types";
import { prepareForwardDraft, prepareReplyDraft, getReplyRecipients, getReplyThreading, hasAdditionalRecipients } from "@mailflare/plugin-sdk/host/components/message-actions/utils";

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
	const { openPreparedDraft } = useCompose();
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
	const handleReply = useCallback((mode: ReplyMode) => {
		setError(null);
		try {
			const prepared = prepareReplyDraft({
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
			// Buttons stay off until the save ends, so a double click makes one draft.
			setPending(true);
			void prepared.created.catch(() => {}).finally(() => setPending(false));
			openPreparedDraft(prepared);
		} catch (replyError) {
			setError(replyError instanceof Error ? replyError.message : t("message.error.reply"));
		}
	}, [mailboxId, senderAddress, ownAddress, subject, bodyText, bodyHtml, sentAt, replyable, ownAddresses, openPreparedDraft, t]);

	function handleForward() {
		if (!message || !messageMeta) return;
		setError(null);
		try {
			const prepared = prepareForwardDraft({
				mailboxId,
				ownAddress,
				message: { ...message, ...messageMeta },
				bodyText,
				bodyHtml,
			});
			setPending(true);
			void prepared.created.catch(() => {}).finally(() => setPending(false));
			openPreparedDraft(prepared);
		} catch (forwardError) {
			setError(forwardError instanceof Error ? forwardError.message : t("message.error.forward"));
		}
	}

	return { handleReply, handleForward, canReplyAll, canForward, pending, error };
}
