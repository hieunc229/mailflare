"use client";

import { useParams } from "next/navigation";
import { MessageSplitLayout } from "../../../../system/components/messages/message-split-layout";
import { useCustomFolderConfig } from "../../../../system/components/messages/use-custom-folder-config";

export default function LabelLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	const params = useParams<{ labelId: string }>();
	const config = useCustomFolderConfig(params.labelId);

	return <MessageSplitLayout config={config}>{children}</MessageSplitLayout>;
}
