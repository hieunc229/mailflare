"use client";

import { sentFolderConfig } from "@mailflare/plugin-sdk/host/components/messages/message-folder-configs";
import { MessageSplitLayout } from "@mailflare/plugin-sdk/host/components/messages/message-split-layout";

export default function SentLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return (
		<MessageSplitLayout config={sentFolderConfig}>
			{children}
		</MessageSplitLayout>
	);
}
