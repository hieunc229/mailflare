"use client";

import { promotionsFolderConfig } from "../../../system/components/messages/message-folder-configs";
import { MessageSplitLayout } from "../../../system/components/messages/message-split-layout";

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
