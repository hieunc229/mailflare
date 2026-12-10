"use client";

import { usePathname } from "next/navigation";
import MessageDetailPage from "./message-detail-page";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import { useSidebar } from "@mailflare/plugin-sdk/host/components/sidebar-state";
import { useIsSingleColumnViewport } from "@mailflare/plugin-sdk/host/components/sidebar-mobile-utils";
import { useMailSearch } from "@mailflare/plugin-sdk/host/components/mail-search/mail-search-context";
import { useSelectedMailbox } from "@mailflare/plugin-sdk/host/components/mailbox-provider";
import { readColumnWidth, readInitialColumnWidth, saveColumnWidth } from "@mailflare/plugin-sdk/host/components/column-width-preferences";
import { ResizeHandle } from "@mailflare/plugin-sdk/host/components/ui/resize-handle";
import { BulkMessageActionBar } from "./bulk-message-action-bar";
import { EmptyMessagePane } from "./empty-message-pane";
import { MessageFolderPage } from "./message-folder-page";
import { MessageDetailNavigationProvider } from "./message-detail-navigation";
import { MessageListStateContext } from "./message-list-state";
import { MessageListVisibilityContext } from "./message-list-visibility";
import { useConversationView } from "@mailflare/plugin-sdk/host/components/messages/use-conversation-view";
import { useTwoColumnReading } from "@mailflare/plugin-sdk/host/components/messages/use-two-column-reading";
import type { MessageListStateControl, MessageSplitLayoutProps, SelectedMessage } from "@mailflare/plugin-sdk/host/components/messages/types";

/** Below this width there is no room for both columns. */
const TWO_COLUMN_MIN_WIDTH = 700;
const READER_MIN_WIDTH = 400;

export function MessageSplitLayout({
	config,
}: MessageSplitLayoutProps) {
	const pathname = usePathname();
	const { query } = useMailSearch();
	const { selectedMailbox } = useSelectedMailbox();
	const [conversationView] = useConversationView();
	const [selectedMessages, setSelectedMessages] = useState<SelectedMessage[]>([]);
	const [offset, setOffset] = useState(0);
	const [unreadOnly, setUnreadOnly] = useState(false);
	const [listWidth, setListWidth] = useState(360);
	const [containerWidth, setContainerWidth] = useState(0);
	const [twoColumnReading] = useTwoColumnReading();
	const containerRef = useRef<HTMLDivElement>(null);
	const narrowViewport = useIsSingleColumnViewport();
	const startWidth = useRef(listWidth);
	const resizedWidth = useRef(listWidth);
	const { t } = useLanguage();
	const { userId, setForcedMinimal } = useSidebar();
	const detailPrefix = `${config.hrefPrefix}/`;
	const selectedMessageId = pathname.startsWith(detailPrefix)
		? pathname.slice(detailPrefix.length).split("/")[0]
		: undefined;
	const twoColumns = twoColumnReading && !narrowViewport && containerWidth >= TWO_COLUMN_MIN_WIDTH;
	const renderedListWidth = Math.max(250, Math.min(listWidth, (containerWidth || 1000) - READER_MIN_WIDTH));
	const hasSelectedMessage = Boolean(selectedMessageId);
	const grouped = conversationView && config.folder !== "drafts";
	const listState = useMemo<MessageListStateControl>(() => ({
		selectedMessages,
		setSelectedMessages,
		offset,
		setOffset,
		unreadOnly,
		setUnreadOnly,
	}), [selectedMessages, offset, unreadOnly]);
	// The layout outlives the page that renders the list, so a filter change
	// resets the shared list here instead of from the page that happens to be
	// mounted. Comparing keys keeps the initial mount from wiping a selection
	// that the split view is about to show.
	const viewKey = [query, selectedMailbox?.id ?? "", config.folder, config.folderId ?? "", grouped, unreadOnly].join("\u0000");
	const previousViewKey = useRef(viewKey);
	const folderKey = `${config.folder}\u0000${config.folderId ?? ""}`;
	const previousFolderKey = useRef(folderKey);
	const showBulkBar = selectedMessages.length > 0 && twoColumns;

	useEffect(() => {
		if (previousViewKey.current === viewKey) return;
		previousViewKey.current = viewKey;
		setOffset(0);
		setSelectedMessages([]);
	}, [viewKey]);

	useEffect(() => {
		if (previousFolderKey.current === folderKey) return;
		previousFolderKey.current = folderKey;
		setUnreadOnly(false);
	}, [folderKey]);

	useLayoutEffect(() => {
		// eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is client-only; restoring it in a lazy initialiser would mismatch the server-rendered markup.
		setListWidth(readInitialColumnWidth("message-list", 360, 250, 1200));
	}, []);

	useEffect(() => {
		if (!userId) return;
		const savedWidth = readColumnWidth(userId, "message-list", readInitialColumnWidth("message-list", 360, 250, 1200), 250, 1200);
		// eslint-disable-next-line react-hooks/set-state-in-effect -- the per-user width lives in localStorage and is only known once the user id resolves.
		setListWidth(savedWidth);
		saveColumnWidth(userId, "message-list", savedWidth);
	}, [userId]);

	useLayoutEffect(() => {
		const container = containerRef.current;
		if (!container) return;
		setContainerWidth(container.clientWidth);
		const observer = new ResizeObserver(() => setContainerWidth(container.clientWidth));
		observer.observe(container);
		return () => observer.disconnect();
	}, []);

	useEffect(() => {
		if (!twoColumns) setForcedMinimal(false);
	}, [twoColumns, setForcedMinimal]);

	useEffect(() => () => setForcedMinimal(false), [setForcedMinimal]);

	// The list lives in the layout, not in a route page, so opening and closing a
	// message never unmounts it. That keeps its state (and its paint) intact when
	// an action sends the reader back to the folder.
	const listHidden = hasSelectedMessage && !twoColumns;

	return (
		<MessageListStateContext.Provider value={listState}>
			<div ref={containerRef} className={`h-full min-h-0 overflow-hidden ${twoColumns ? "grid" : ""}`} style={twoColumns ? { gridTemplateColumns: `${renderedListWidth}px minmax(0,1fr)` } : undefined}>
				<div
					className={`relative h-full min-h-0 min-w-0 overflow-hidden bg-white ${listHidden ? "hidden" : twoColumns ? "border-r border-neutral-200" : ""}`}
					aria-hidden={listHidden || undefined}
					inert={listHidden || undefined}
				>
					<div className="h-full overflow-hidden">
						<MessageFolderPage
							config={config}
							compact={twoColumns}
							selectedMessageId={selectedMessageId}
						/>
					</div>
					{twoColumns && (
						<ResizeHandle
							label={t("list.resize")}
							onResizeStart={() => { startWidth.current = listWidth; resizedWidth.current = listWidth; }}
							onResize={(delta) => {
								const requestedWidth = startWidth.current + delta;
								setForcedMinimal(requestedWidth < 250);
								resizedWidth.current = Math.max(250, Math.min(requestedWidth, Math.max(250, (containerRef.current?.clientWidth ?? 1000) - READER_MIN_WIDTH)));
								setListWidth(resizedWidth.current);
							}}
							onResizeEnd={() => saveColumnWidth(userId, "message-list", resizedWidth.current)}
						/>
					)}
				</div>
				{(selectedMessageId || twoColumns) && (
					<MessageListVisibilityContext.Provider value={{ visible: twoColumns, singleColumn: !twoColumns, backHref: config.hrefPrefix, backLabel: config.titleKey ? t(config.titleKey) : config.title }}>
						<MessageDetailNavigationProvider config={config} currentMessageId={selectedMessageId}>
							{/* Where the reader's text starts: under the avatar beside the list, past it when alone on a wide screen. */}
							<section className={`min-h-0 min-w-0 overflow-hidden bg-white flex flex-col h-full [--reader-indent:30px] ${twoColumns ? "" : "lg:[--reader-indent:78px]"}`}>
								{showBulkBar && (
									<BulkMessageActionBar
										folder={config.folderId ? undefined : config.folder}
										selectedMessages={selectedMessages}
										onClearSelection={() => setSelectedMessages([])}
									/>
								)}
								{/* Drawn from the URL instead of the route's page, so a click never waits for the server. */}
								{selectedMessageId ? <MessageDetailPage /> : <EmptyMessagePane folder={config.folder} />}
							</section>
						</MessageDetailNavigationProvider>
					</MessageListVisibilityContext.Provider>
				)}
			</div>
		</MessageListStateContext.Provider>
	);
}
