"use client";

import { LabelChips } from "./label-chips";
import { useConversationLabels } from "../../lib/labels/client";

/** The labels on the open conversation, beside the subject. */
export function ConversationLabels({ messageId, className }: { messageId: string; className?: string }) {
	const { labels } = useConversationLabels(messageId, true);
	return <LabelChips labels={labels} className={className} />;
}
