"use client";

import { inboxFolderConfig } from "../../../system/components/messages/message-folder-configs";
import { MessageSplitLayout } from "../../../system/components/messages/message-split-layout";

export default function InboxLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return (
		<MessageSplitLayout config={inboxFolderConfig}>
			{children}
		</MessageSplitLayout>
	);
}
