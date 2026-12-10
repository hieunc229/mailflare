"use client";

import { MessageSplitLayout } from "@mailflare/plugin-sdk/host/components/messages/message-split-layout";
import { snoozedFolderConfig } from "@mailflare/plugin-sdk/host/components/messages/message-folder-configs";

export default function SnoozedLayout({ children }: { children: React.ReactNode }) {
	return <MessageSplitLayout config={snoozedFolderConfig}>{children}</MessageSplitLayout>;
}
