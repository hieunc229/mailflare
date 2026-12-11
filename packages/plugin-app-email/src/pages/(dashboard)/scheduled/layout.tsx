"use client";

import { scheduledFolderConfig } from "../../../system/components/messages/message-folder-configs";
import { MessageSplitLayout } from "../../../system/components/messages/message-split-layout";

export default function ScheduledLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return (
		<MessageSplitLayout config={scheduledFolderConfig}>
			{children}
		</MessageSplitLayout>
	);
}
