"use client";

import { trashFolderConfig } from "@mailflare/plugin-sdk/host/components/messages/message-folder-configs";
import { MessageSplitLayout } from "@mailflare/plugin-sdk/host/components/messages/message-split-layout";

export default function TrashLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return (
		<MessageSplitLayout config={trashFolderConfig}>
			{children}
		</MessageSplitLayout>
	);
}
