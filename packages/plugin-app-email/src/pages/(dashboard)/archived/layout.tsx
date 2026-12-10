"use client";

import { archivedFolderConfig } from "@mailflare/plugin-sdk/host/components/messages/message-folder-configs";
import { MessageSplitLayout } from "@mailflare/plugin-sdk/host/components/messages/message-split-layout";

export default function ArchivedLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return (
		<MessageSplitLayout config={archivedFolderConfig}>
			{children}
		</MessageSplitLayout>
	);
}
