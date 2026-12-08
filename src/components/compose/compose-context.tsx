"use client";

import { AUTH_SESSION_CHANGED_EVENT } from "@/lib/auth/client";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { SendNoticeParts } from "./send-notice-utils";
import type { ComposePreparedDraft } from "./types";

export type ComposeNoticeAction = { label: string; onClick: () => void | Promise<void> };

export type ComposeNoticePoll = {
	messageId: string;
	/** Called once the message is sent, failed or returned to Drafts. */
	onStatus: (status: "sent" | "failed" | "cancelled") => void;
};

export type ComposeNoticeOptions = {
	actions?: ComposeNoticeAction[];
	parts?: SendNoticeParts;
	/** `loading` shows a spinner and stays until the next notice replaces it. */
	tone?: "success" | "error" | "loading";
	durationMs?: number;
	countdown?: { endAt: number };
	/** Called once when the countdown reaches zero; the callback decides what replaces the toast. */
	onCountdownEnd?: () => void;
	/** Polls the message's delivery status while the toast is visible. */
	poll?: ComposeNoticePoll;
};

type ComposeContextValue = {
	open: boolean;
	draftId: string | null;
	/** Recipients the next fresh composer starts with, e.g. "Email contact" from the Contacts page. */
	initialTo: string[] | null;
	openComposer: (options?: { to?: string[] }) => void;
	openDraftComposer: (draftId: string) => void;
	/** The reply or forward being shown before its draft is saved. */
	prepared: ComposePreparedDraft | null;
	openPreparedDraft: (prepared: ComposePreparedDraft) => void;
	closeComposer: () => void;
	notice: ComposeNotice | null;
	/** Shows a toast and returns its id; `actions` adds buttons, `durationMs` overrides the default 3.2s. */
	showNotice: (message: string | null, options?: ComposeNoticeOptions) => number | null;
	/** Whether a notice id is still the latest one; async actions use it to avoid replacing a newer toast. */
	isCurrentNotice: (id: number) => boolean;
};

export type ComposeNotice = {
	id: number;
	message: string;
	parts?: SendNoticeParts;
	actions: ComposeNoticeAction[];
	tone: "success" | "error" | "loading";
	durationMs: number;
	countdown?: { endAt: number };
	onCountdownEnd?: () => void;
	poll?: ComposeNoticePoll;
};

const ComposeContext = createContext<ComposeContextValue | null>(null);

export function useCompose() {
	const ctx = useContext(ComposeContext);
	if (!ctx) throw new Error("useCompose must be used within ComposeProvider");
	return ctx;
}

export function ComposeProvider({ children }: { children: ReactNode }) {
	const [open, setOpen] = useState(false);
	const [draftId, setDraftId] = useState<string | null>(null);
	const [initialTo, setInitialTo] = useState<string[] | null>(null);
	const [prepared, setPrepared] = useState<ComposePreparedDraft | null>(null);
	const opener = useRef<HTMLElement | null>(null);

	function rememberOpener() {
		opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
	}
	const [notice, setNotice] = useState<ComposeNotice | null>(null);
	const noticeId = useRef(0);

	// The dashboard outlives an account switch; an open composer belongs to the previous account.
	useEffect(() => {
		function reset() {
			setOpen(false);
			setDraftId(null);
			setInitialTo(null);
			setPrepared(null);
			setNotice(null);
			opener.current = null;
		}
		window.addEventListener(AUTH_SESSION_CHANGED_EVENT, reset);
		return () => window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, reset);
	}, []);

	useEffect(() => {
		if (!notice) return;
		// A countdown notice normally replaces itself when it reaches zero. The extra
		// grace keeps that transition ahead of dismissal and still clears the notice if
		// the layout has no toast mounted.
		const timeout = Math.max(0, notice.durationMs) + (notice.onCountdownEnd ? 2000 : 0);
		const timer = setTimeout(() => setNotice(null), timeout);
		return () => clearTimeout(timer);
	}, [notice]);

	return (
		<ComposeContext.Provider
			value={{
				open,
				draftId,
				initialTo,
				prepared,
				openPreparedDraft: (next) => {
					if (!open) rememberOpener();
					setDraftId(null);
					setInitialTo(null);
					setPrepared(next);
					setOpen(true);
				},
				openComposer: (options) => {
					rememberOpener();
					setPrepared(null);
					setDraftId(null);
					setInitialTo(options?.to?.length ? options.to : null);
					setOpen(true);
				},
				openDraftComposer: (nextDraftId) => {
					if (!open) rememberOpener();
					setPrepared(null);
					setDraftId(nextDraftId);
					setInitialTo(null);
					setOpen(true);
				},
				closeComposer: () => {
					setOpen(false);
					setPrepared(null);
					setDraftId(null);
					setInitialTo(null);
					const previous = opener.current;
					opener.current = null;
					if (previous) requestAnimationFrame(() => { if (previous.isConnected) previous.focus(); });
				},
				notice,
				showNotice: (message, options) => {
					const id = ++noticeId.current;
					setNotice(message ? {
						id,
						message,
						parts: options?.parts,
						actions: options?.actions ?? [],
						tone: options?.tone ?? "success",
						durationMs: options?.durationMs ?? (options?.tone === "loading" ? 120_000 : 3200),
						countdown: options?.countdown,
						onCountdownEnd: options?.onCountdownEnd,
						poll: options?.poll,
					} : null);
					return message ? id : null;
				},
				isCurrentNotice: (id) => noticeId.current === id,
			}}
		>
			{children}
		</ComposeContext.Provider>
	);
}
