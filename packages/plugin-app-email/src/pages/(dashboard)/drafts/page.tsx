"use client";

import { FileText } from "@mailflare/plugin-sdk/host/components/icons";
import { MessageFolderPage } from "@mailflare/plugin-sdk/host/components/messages/message-folder-page";
import type { MessageFolderConfig } from "@mailflare/plugin-sdk/host/components/messages/types";

const draftsFolderConfig: MessageFolderConfig = {
	folder: "drafts",
	title: "Drafts",
	titleKey: "navigation.drafts",
	emptyText: "No drafts",
	emptyTextKey: "folder.drafts.empty",
	hrefPrefix: "/drafts",
	icon: FileText,
	badgeVariant: "outline",
};

export default function DraftsPage() {
	return <MessageFolderPage config={draftsFolderConfig} />;
}
