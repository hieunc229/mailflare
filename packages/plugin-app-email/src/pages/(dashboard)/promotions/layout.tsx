"use client";

import { promotionsFolderConfig } from "@mailflare/plugin-sdk/host/components/messages/message-folder-configs";
import { MessageSplitLayout } from "@mailflare/plugin-sdk/host/components/messages/message-split-layout";

export default function PromotionsLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return (
		<MessageSplitLayout config={promotionsFolderConfig}>
			{children}
		</MessageSplitLayout>
	);
}
