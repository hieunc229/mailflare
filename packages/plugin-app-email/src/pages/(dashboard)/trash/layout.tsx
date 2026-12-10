"use client";

import { trashFolderConfig } from "../../../system/components/messages/message-folder-configs";
import { MessageSplitLayout } from "../../../system/components/messages/message-split-layout";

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
