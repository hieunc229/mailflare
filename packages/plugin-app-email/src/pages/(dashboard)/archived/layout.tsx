"use client";

import { archivedFolderConfig } from "../../../system/components/messages/message-folder-configs";
import { MessageSplitLayout } from "../../../system/components/messages/message-split-layout";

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
