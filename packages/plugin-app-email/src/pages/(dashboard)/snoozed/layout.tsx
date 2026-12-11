"use client";

import { MessageSplitLayout } from "../../../system/components/messages/message-split-layout";
import { snoozedFolderConfig } from "../../../system/components/messages/message-folder-configs";

export default function SnoozedLayout({ children }: { children: React.ReactNode }) {
	return <MessageSplitLayout config={snoozedFolderConfig}>{children}</MessageSplitLayout>;
}
