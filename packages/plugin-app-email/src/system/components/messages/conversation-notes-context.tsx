"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { authFetch } from "@mailflare/plugin-sdk/host/lib/auth/client";
import type { ConversationNote } from "@mailflare/plugin-sdk/host/lib/notes/types";
import { changeCachedConversationNotes, fetchConversationNotes, peekConversationNotes, subscribeConversationNotes } from "./conversation-notes-cache";
import type { ConversationNotesProviderProps, ConversationNotesState } from "./conversation-notes-types";

const ConversationNotesContext = createContext<ConversationNotesState | null>(null);

/**
 * The notes of the open conversation, shared by the toolbar button, the notes
 * under the subject and each email's menu.
 */
export function ConversationNotesProvider({ messageId, conversationKey = messageId, emails, children }: ConversationNotesProviderProps) {
	const [notes, setNotes] = useState<ConversationNote[]>(() => peekConversationNotes(conversationKey) ?? []);
	const [loading, setLoading] = useState(() => !peekConversationNotes(conversationKey));
	const [open, setOpen] = useState(false);
	const [attachTo, setAttachTo] = useState<string | null>(null);
	const [draft, setDraft] = useState("");
	const [adding, setAdding] = useState(false);
	const [editDrafts, setEditDrafts] = useState<Record<string, string>>({});
	const [focusRequest, setFocusRequest] = useState(0);
	const mounted = useRef(true);

	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);

	useEffect(() => {
		let active = true;
		const unsubscribe = subscribeConversationNotes(conversationKey, (next) => {
			if (next === undefined) active = false;
			setNotes(next ?? []);
			setLoading(false);
		});
		void fetchConversationNotes(messageId, conversationKey).then((next) => {
			if (active) setNotes(next);
		}).catch(() => {}).finally(() => {
			if (active) setLoading(false);
		});
		return () => {
			active = false;
			unsubscribe();
		};
	}, [messageId, conversationKey]);

	const startNote = useCallback((target?: string) => {
		setAttachTo(target ?? null);
		setOpen(true);
		setFocusRequest((count) => count + 1);
	}, []);

	const focusHandled = useCallback(() => setFocusRequest(0), []);

	const setEditDraft = useCallback((noteId: string, html: string | null) => {
		setEditDrafts((current) => {
			const next = { ...current };
			if (html === null) delete next[noteId];
			else next[noteId] = html;
			return next;
		});
	}, []);

	const add = useCallback(async (html: string) => {
		setAdding(true);
		try {
			const note = await sendNote(`/api/messages/${attachTo ?? messageId}/notes`, "POST", { html, attachToMessage: attachTo !== null });
			changeCachedConversationNotes(conversationKey, (current) => [...current, note]);
			if (!mounted.current) return;
			setNotes((current) => current.some((item) => item.id === note.id) ? current : [...current, note]);
			setAttachTo(null);
			setDraft("");
		} finally {
			if (mounted.current) setAdding(false);
		}
	}, [attachTo, messageId, conversationKey]);

	const update = useCallback(async (noteId: string, html: string) => {
		const note = await sendNote(`/api/messages/${messageId}/notes/${noteId}`, "PATCH", { html });
		changeCachedConversationNotes(conversationKey, (current) => current.map((item) => item.id === noteId ? note : item));
		if (!mounted.current) return;
		setNotes((current) => current.map((item) => (item.id === noteId ? note : item)));
		setEditDraft(noteId, null);
	}, [messageId, conversationKey, setEditDraft]);

	const remove = useCallback(async (noteId: string) => {
		const response = await authFetch(`/api/messages/${messageId}/notes/${noteId}`, { method: "DELETE" });
		if (!response.ok && response.status !== 404) throw new Error("Note delete failed");
		changeCachedConversationNotes(conversationKey, (current) => current.filter((item) => item.id !== noteId));
		if (!mounted.current) return;
		setNotes((current) => current.filter((item) => item.id !== noteId));
		setEditDraft(noteId, null);
	}, [messageId, conversationKey, setEditDraft]);

	const emailById = useMemo(() => new Map(emails.map((item) => [item.id, item])), [emails]);
	const email = useCallback((id: string) => emailById.get(id), [emailById]);

	const value = useMemo<ConversationNotesState>(
		() => ({ notes, messageId, loading, open, setOpen, attachTo, setAttachTo, startNote, focusRequest, focusHandled, draft, setDraft, adding, editDrafts, setEditDraft, email, add, update, remove }),
		[notes, messageId, loading, open, attachTo, startNote, focusRequest, focusHandled, draft, adding, editDrafts, setEditDraft, email, add, update, remove],
	);
	return <ConversationNotesContext.Provider value={value}>{children}</ConversationNotesContext.Provider>;
}

/** The open conversation's notes; null outside a conversation page. */
export function useConversationNotes(): ConversationNotesState | null {
	return useContext(ConversationNotesContext);
}

async function sendNote(url: string, method: "POST" | "PATCH", body: Record<string, unknown>): Promise<ConversationNote> {
	const response = await authFetch(url, {
		method,
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
	const data = (await response.json().catch(() => null)) as { note?: ConversationNote; error?: string } | null;
	if (!response.ok || !data?.note) throw new Error(data?.error ?? "Note save failed");
	return data.note;
}
