"use client";

import { useEffect, useRef } from "react";
import type { MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { fetchCachedMessageDetail, getCachedMessageDetail, primeMessageDetail } from "@mailflare/plugin-sdk/host/lib/messages/detail-cache";
import { fetchInviteCard, getCachedInviteCard } from "../../lib/calendar/invite-cache";
import { findInviteAttachment } from "@mailflare/plugin-sdk/host/lib/calendar/invite-attachment";
import { FULL_ROUTE_PREFETCH } from "@mailflare/plugin-sdk/host/lib/navigation/prefetch";
import type { Message } from "@mailflare/plugin-sdk/host/hooks/types";
import type { CachedMessageDetail } from "@mailflare/plugin-sdk/host/lib/messages/detail-cache-types";
import type { MessageNavigationState } from "./message-navigation-types";

const HOVER_PREFETCH_DELAY_MS = 120;

export function useMessageNavigation(href: string, message: Message): MessageNavigationState {
	const router = useRouter();
	const hoverTimer = useRef<number | null>(null);
	const idleCallback = useRef<number | null>(null);
	const routePrefetched = useRef(false);

	useEffect(() => () => {
		if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
		if (idleCallback.current !== null && "cancelIdleCallback" in window) window.cancelIdleCallback(idleCallback.current);
	}, []);

	function prefetchRoute() {
		if (routePrefetched.current) return;
		routePrefetched.current = true;
		// A dynamic route only gets a shell from automatic prefetch.
		router.prefetch(href, FULL_ROUTE_PREFETCH);
	}

	function warmInvite(detail?: CachedMessageDetail) {
		if (getCachedInviteCard(message.id) !== undefined) return;
		if (!detail?.attachments || !findInviteAttachment(detail.attachments)) return;
		void fetchInviteCard(message.id).catch(() => {});
	}

	function warmDetail() {
		const cached = getCachedMessageDetail(message.id);
		if (cached?.body) {
			warmInvite(cached);
			return;
		}
		// Seed the header while the body loads.
		primeMessageDetail({ ...message, read: message.read });
		void fetchCachedMessageDetail(message.id, true)
			.then((detail) => warmInvite(detail))
			.catch(() => {});
	}

	function prefetch() {
		prefetchRoute();
		const cached = getCachedMessageDetail(message.id);
		if (cached?.body) {
			warmInvite(cached);
			return;
		}
		if (hoverTimer.current) return;
		hoverTimer.current = window.setTimeout(() => {
			hoverTimer.current = null;
			if ("requestIdleCallback" in window) {
				idleCallback.current = window.requestIdleCallback(warmDetail, { timeout: 400 });
			} else {
				warmDetail();
			}
		}, HOVER_PREFETCH_DELAY_MS);
	}

	function prefetchNow() {
		prefetchRoute();
		// Start the invitation in parallel with the body for a tap that is about to navigate.
		warmInvite(getCachedMessageDetail(message.id));
		warmDetail();
	}

	function cancelPrefetch() {
		if (hoverTimer.current) {
			window.clearTimeout(hoverTimer.current);
			hoverTimer.current = null;
		}
		if (idleCallback.current !== null && "cancelIdleCallback" in window) {
			window.cancelIdleCallback(idleCallback.current);
			idleCallback.current = null;
		}
	}

	function onNavigate(event: MouseEvent<HTMLAnchorElement>, markRead = false) {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		prefetchRoute();
		primeMessageDetail({ ...message, read: markRead || message.read });
		warmInvite(getCachedMessageDetail(message.id));
		// URL only: router.push would hold the old screen until the server answered.
		window.history.pushState(null, "", href);
	}

	return { onNavigate, prefetch, prefetchNow, cancelPrefetch };
}
