"use client";

import { spamFolderConfig } from "@mailflare/plugin-sdk/host/components/messages/message-folder-configs";
import { MessageSplitLayout } from "@mailflare/plugin-sdk/host/components/messages/message-split-layout";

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
