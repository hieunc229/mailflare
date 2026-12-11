"use client";

import { Tag } from "@mailflare/plugin-sdk/host/components/icons";
import { useEffect, useMemo, useState } from "react";
import { useSelectedMailbox } from "@mailflare/plugin-sdk/host/components/mailbox-provider";
import { getMailboxFolders } from "@mailflare/plugin-sdk/host/lib/folders/client";
import type { CustomFolderSummary } from "./custom-folder-config-types";
import type { MessageFolderConfig } from "@mailflare/plugin-sdk/host/components/messages/types";

/** A label is the inbox list filtered to conversations that carry it. Mail is not moved. */
export function useCustomFolderConfig(folderId: string): MessageFolderConfig {
	const { selectedMailbox } = useSelectedMailbox();
	const [folderName, setFolderName] = useState("Label");
	const [revision, setRevision] = useState(0);

	useEffect(() => {
		const reload = () => setRevision((value) => value + 1);
		window.addEventListener("mailflare:folders-changed", reload);
		return () => window.removeEventListener("mailflare:folders-changed", reload);
	}, []);

	useEffect(() => {
		if (!selectedMailbox?.id) return;
		let cancelled = false;
		getMailboxFolders<{ folders?: CustomFolderSummary[] }>(selectedMailbox.id)
			.then((data) => {
				if (cancelled) return;
				const folder = data.folders?.find((item) => item.id === folderId);
				if (folder) setFolderName(folder.name);
			})
			.catch(() => {});

		return () => {
			cancelled = true;
		};
	}, [folderId, selectedMailbox?.id, revision]);

	return useMemo(
		() => ({
			folder: "inbox" as const,
			labelId: folderId,
			title: folderName,
			emptyText: "No emails with this label",
			emptyTextKey: "label.empty",
			hrefPrefix: `/labels/${folderId}`,
			icon: Tag,
			showRowBadge: false,
		}),
		[folderId, folderName],
	);
}
