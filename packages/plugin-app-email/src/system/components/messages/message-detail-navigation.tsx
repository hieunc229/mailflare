"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight } from "@mailflare/plugin-sdk/host/components/icons";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import { Button } from "@mailflare/plugin-sdk/host/components/ui/button";
import { Tooltip } from "@mailflare/plugin-sdk/host/components/ui/tooltip";
import { useSelectedMailbox } from "@mailflare/plugin-sdk/host/components/mailbox-provider";
import { authFetch } from "@mailflare/plugin-sdk/host/lib/auth/client";
import { fetchCachedMessageDetail, getCachedMessageDetail } from "@mailflare/plugin-sdk/host/lib/messages/detail-cache";
import { fetchInviteCard, getCachedInviteCard } from "../../lib/calendar/invite-cache";
import { findInviteAttachment } from "@mailflare/plugin-sdk/host/lib/calendar/invite-attachment";
import { FULL_ROUTE_PREFETCH } from "@mailflare/plugin-sdk/host/lib/navigation/prefetch";
import type { CachedMessageDetail } from "@mailflare/plugin-sdk/host/lib/messages/detail-cache-types";
import type { MessageNavigationResponse } from "@mailflare/plugin-sdk/host/app/api/messages/navigation/types";
import type { MessageDetailNavigationContextValue, MessageDetailNavigationProps, MessageDetailNavigationProviderProps, MessageDetailNavigationSnapshot, OpenedUnreadMessages } from "./message-detail-navigation-types";
import { getAutoAdvanceId, getMessageDetailNavigationState, takeOpenedUnreadMessage } from "./message-detail-navigation-utils";
import { useAutoAdvanceEnabled } from "@mailflare/plugin-sdk/host/components/messages/use-auto-advance";
import { useConversationView } from "@mailflare/plugin-sdk/host/components/messages/use-conversation-view";

const NavigationContext = createContext<MessageDetailNavigationContextValue | null>(null);

/** Seed the invite cache once the detail is known, or right away when the attachment state is still unknown. */
function warmMessageInvite(messageId: string, detail?: CachedMessageDetail) {
	if (getCachedInviteCard(messageId) !== undefined) return;
	if (!detail?.attachments || !findInviteAttachment(detail.attachments)) return;
	void fetchInviteCard(messageId).catch(() => {});
}

export function MessageDetailNavigationProvider({ children, config, currentMessageId }: MessageDetailNavigationProviderProps) {
	const { selectedMailbox, isLoading: mailboxesLoading } = useSelectedMailbox();
	const [conversationView] = useConversationView();
	const grouped = conversationView && config.folder !== "drafts";
	const mailboxId = selectedMailbox?.id;
	const key = `${config.folder}:${config.folderId ?? ""}:${config.labelId ?? ""}:${mailboxId ?? "all"}:${grouped}`;
	const [snapshot, setSnapshot] = useState<MessageDetailNavigationSnapshot>({ key: "", entries: [] });
	const [openedUnread, setOpenedUnread] = useState<OpenedUnreadMessages>({ key: "", ids: new Set() });
	const recordUnread = useCallback((messageId: string) => {
		setOpenedUnread((current) => {
			const ids = new Set(current.key === key ? current.ids : []);
			ids.add(messageId);
			return { key, ids };
		});
	}, [key]);

	const [dropped, setDropped] = useState<OpenedUnreadMessages>({ key: "", ids: new Set() });
	const dropEntry = useCallback((messageId: string) => {
		setDropped((current) => {
			const ids = new Set(current.key === key ? current.ids : []);
			ids.add(messageId);
			return { key, ids };
		});
	}, [key]);

	useEffect(() => {
		const messageId = takeOpenedUnreadMessage();
		// eslint-disable-next-line react-hooks/set-state-in-effect -- consumes a one-shot sessionStorage handoff, a side effect that cannot run during render.
		if (messageId) recordUnread(messageId);
		// The provider is already mounted when a message is opened beside the empty reader.
	}, [recordUnread, currentMessageId]);

	// Re-anchor if the open message falls outside the loaded window.
	const currentIndex = snapshot.key === key && currentMessageId
		? snapshot.entries.findIndex((entry) => entry.id === currentMessageId)
		: -1;
	const beyondWindow = snapshot.key !== key
		|| (snapshot.entries.length > 0 && currentIndex === -1)
		|| (currentIndex === 0 && snapshot.hasNewer === true)
		|| (currentIndex === snapshot.entries.length - 1 && snapshot.hasOlder === true);
	const requestAnchor = currentMessageId && beyondWindow ? currentMessageId : undefined;

	useEffect(() => {
		if (mailboxesLoading || !requestAnchor) return;
		let cancelled = false;
		const params = new URLSearchParams({ folder: config.folder });
		if (config.folderId) params.set("folderId", config.folderId);
		if (config.labelId) params.set("labelId", config.labelId);
		if (mailboxId) params.set("mailboxId", mailboxId);
		if (grouped) params.set("group", "thread");
		params.set("around", requestAnchor);
		void authFetch(`/api/messages/navigation?${params.toString()}`)
			.then((response) => {
				if (!response.ok) throw new Error("Unable to load message navigation");
				return response.json() as Promise<MessageNavigationResponse>;
			})
			.then((response) => {
				if (!cancelled) setSnapshot({ key, entries: response.messages, hasNewer: response.hasNewer, hasOlder: response.hasOlder });
			})
			.catch(() => {
				if (!cancelled) setSnapshot({ key, entries: [] });
			});
		return () => { cancelled = true; };
	}, [config.folder, config.folderId, config.labelId, grouped, key, mailboxId, mailboxesLoading, requestAnchor]);

	const unreadIds = openedUnread.key === key ? openedUnread.ids : null;
	const droppedIds = dropped.key === key ? dropped.ids : null;
	const entries = snapshot.key === key
		? snapshot.entries
			.filter((entry) => !droppedIds?.has(entry.id))
			.map((entry) => ({ ...entry, unread: entry.unread || !!unreadIds?.has(entry.id) }))
		: [];
	return <NavigationContext.Provider value={{ entries, hrefPrefix: config.hrefPrefix, recordUnread, dropEntry }}>{children}</NavigationContext.Provider>;
}

/**
 * Call after `messageId` was moved out of the open list. With auto-advance on it
 * returns the next message's href (and hides the moved one from the arrows);
 * otherwise null, so the caller falls back to the list.
 */
export function useAutoAdvance(messageId: string): () => string | null {
	const context = useContext(NavigationContext);
	const [enabled] = useAutoAdvanceEnabled();
	return useCallback(() => {
		if (!enabled || !context) return null;
		const targetId = getAutoAdvanceId(context.entries, messageId);
		if (!targetId) return null;
		context.dropEntry(messageId);
		return `${context.hrefPrefix}/${targetId}`;
	}, [context, enabled, messageId]);
}

export function MessageDetailNavigation({ messageId, unread }: MessageDetailNavigationProps) {
	const { t } = useLanguage();
	const context = useContext(NavigationContext);
	const recordUnread = context?.recordUnread;
	const router = useRouter();
	useEffect(() => {
		if (unread) recordUnread?.(messageId);
	}, [recordUnread, messageId, unread]);

	const navigation = context
		? getMessageDetailNavigationState(context.entries, messageId)
		: null;
	const previousId = navigation?.previousId ?? null;
	const nextId = navigation?.nextId ?? null;
	const unreadOrder = navigation?.unreadOrder ?? 0;
	const totalUnread = navigation?.totalUnread ?? 0;

	useEffect(() => {
		if (!previousId && !nextId) return;
		const warm = (id: string | null) => {
			if (!id) return;
			const cached = getCachedMessageDetail(id);
			if (cached?.body) {
				warmMessageInvite(id, cached);
				return;
			}
			void fetchCachedMessageDetail(id, true)
				.then((detail) => warmMessageInvite(id, detail))
				.catch(() => {});
		};
		const run = () => {
			warm(previousId);
			warm(nextId);
		};
		if ("requestIdleCallback" in window) {
			const id = window.requestIdleCallback(run, { timeout: 1000 });
			return () => window.cancelIdleCallback(id);
		}
		const timer = setTimeout(run, 250);
		return () => clearTimeout(timer);
	}, [nextId, previousId]);

	if (!context) return null;
	const hrefPrefix = context.hrefPrefix;

	function prefetchMessage(id: string | null, immediateInvite = false) {
		if (!id) return;
		router.prefetch(`${hrefPrefix}/${id}`, FULL_ROUTE_PREFETCH);
		const cached = getCachedMessageDetail(id);
		if (immediateInvite) warmMessageInvite(id, cached);
		if (cached?.body) {
			warmMessageInvite(id, cached);
			return;
		}
		void fetchCachedMessageDetail(id, true)
			.then((detail) => warmMessageInvite(id, detail))
			.catch(() => {});
	}

	return (
		<div className="ml-auto flex shrink-0 items-center gap-2 text-neutral-500">
			{totalUnread > 0 && (
			<span className="mr-2 whitespace-nowrap text-xs" aria-live="polite">
				{t("message.nav.unreadPosition", { position: unreadOrder, total: totalUnread })}
			</span>
			)}
			<Tooltip label={t("message.nav.newer")}>
				<Button
					type="button"
					variant="round"
					size="round"
					className="text-fg"
					aria-label={t("message.nav.newer")}
					disabled={!previousId}
					onPointerEnter={() => prefetchMessage(previousId)}
					onFocus={() => prefetchMessage(previousId)}
					onTouchStart={() => prefetchMessage(previousId, true)}
					onClick={() => {
						prefetchMessage(previousId, true);
						if (previousId) window.history.pushState(null, "", `${hrefPrefix}/${previousId}`);
					}}
				>
					<ChevronLeft size={14} strokeWidth={4} />
				</Button>
			</Tooltip>
			<Tooltip label={t("message.nav.older")}>
				<Button
					type="button"
					variant="round"
					size="round"
					className="text-fg"
					aria-label={t("message.nav.older")}
					disabled={!nextId}
					onPointerEnter={() => prefetchMessage(nextId)}
					onFocus={() => prefetchMessage(nextId)}
					onTouchStart={() => prefetchMessage(nextId, true)}
					onClick={() => {
						prefetchMessage(nextId, true);
						if (nextId) window.history.pushState(null, "", `${hrefPrefix}/${nextId}`);
					}}
				>
					<ChevronRight size={14} strokeWidth={4} />
				</Button>
			</Tooltip>
		</div>
	);
}
