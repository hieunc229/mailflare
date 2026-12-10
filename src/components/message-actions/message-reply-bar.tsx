"use client";

import { Forward, Reply, ReplyAll } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/design-system";
import type { ReplyActionsInput } from "./types";
import { useReplyActions } from "./use-reply-actions";

/** Reply, reply all and forward, pinned under the reader and lined up with the message body. */
export function MessageReplyBar(props: ReplyActionsInput) {
	const { t } = useLanguage();
	const { handleReply, handleForward, canReplyAll, canForward, pending, error } = useReplyActions(props);
	const actions = [
		{ label: t("message.reply"), Icon: Reply, run: () => handleReply("reply"), show: true },
		{ label: t("message.replyAll"), Icon: ReplyAll, run: () => handleReply("replyAll"), show: canReplyAll },
		{ label: t("message.forward"), Icon: Forward, run: handleForward, show: canForward },
	];

	return (
		<div className="flex shrink-0 flex-wrap items-center gap-2 bg-surface px-4 py-3 sm:pl-[var(--reader-indent,30px)]">
			{actions.filter((action) => action.show).map(({ label, Icon, run }) => (
				<Button key={label} type="button" variant="outline" size="default" disabled={pending} onClick={() => void run()}>
					<Icon size={18} />
					{label}
				</Button>
			))}
			{error && <span role="alert" className="text-xs text-danger">{error}</span>}
		</div>
	);
}
