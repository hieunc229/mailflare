"use client";

import { spamFolderConfig } from "../../../system/components/messages/message-folder-configs";
import { MessageSplitLayout } from "../../../system/components/messages/message-split-layout";

export default function SpamLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return (
		<MessageSplitLayout config={spamFolderConfig}>
			{children}
		</MessageSplitLayout>
	);
}
