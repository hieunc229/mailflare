"use client";

import { useParams } from "next/navigation";
import { MessageSplitLayout } from "@mailflare/plugin-sdk/host/components/messages/message-split-layout";
import { useCustomFolderConfig } from "@mailflare/plugin-sdk/host/components/messages/use-custom-folder-config";

export default function LabelLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	const params = useParams<{ labelId: string }>();
	const config = useCustomFolderConfig(params.labelId);

	return <MessageSplitLayout config={config}>{children}</MessageSplitLayout>;
}
