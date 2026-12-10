import { AUTH_SESSION_CHANGED_EVENT, authFetch } from "@mailflare/plugin-sdk/host/lib/auth/client";
import type { ConversationNote } from "@mailflare/plugin-sdk/host/lib/notes/types";

const MAX_AGE = 30_000;
const MAX_ENTRIES = 40;
const cache = new Map<string, { notes: ConversationNote[]; expires: number }>();
const requests = new Map<string, Promise<ConversationNote[]>>();
const listeners = new Map<string, Set<(notes: ConversationNote[] | undefined) => void>>();
let session = 0;

if (typeof window !== "undefined") window.addEventListener(AUTH_SESSION_CHANGED_EVENT, () => {
	session += 1;
	cache.clear();
	requests.clear();
	for (const observers of listeners.values()) for (const observe of observers) observe(undefined);
});

export function peekConversationNotes(messageId: string) {
	const entry = cache.get(messageId);
	return entry && entry.expires > Date.now() ? entry.notes : undefined;
}

export function subscribeConversationNotes(messageId: string, observer: (notes: ConversationNote[] | undefined) => void) {
	const observers = listeners.get(messageId) ?? new Set();
	observers.add(observer);
	listeners.set(messageId, observers);
	return () => {
		observers.delete(observer);
		if (!observers.size) listeners.delete(messageId);
	};
}

function saveConversationNotes(messageId: string, notes: ConversationNote[]) {
	cache.delete(messageId);
	cache.set(messageId, { notes, expires: Date.now() + MAX_AGE });
	if (cache.size > MAX_ENTRIES) {
		const oldest = cache.keys().next().value;
		if (oldest) cache.delete(oldest);
	}
}

export function fetchConversationNotes(messageId: string, key: string): Promise<ConversationNote[]> {
	const cached = peekConversationNotes(key);
	if (cached) return Promise.resolve(cached);
	const pending = requests.get(key);
	if (pending) return pending;
	const version = session;
	const request = authFetch(`/api/messages/${encodeURIComponent(messageId)}/notes`).then(async (response) => {
		if (!response.ok) throw new Error("Unable to load conversation notes");
		const { notes = [] } = await response.json() as { notes?: ConversationNote[] };
		if (version !== session || requests.get(key) !== request) throw new Error("Conversation notes changed");
		saveConversationNotes(key, notes);
		return notes;
	}).finally(() => {
		if (requests.get(key) === request) requests.delete(key);
	});
	requests.set(key, request);
	return request;
}

export function changeCachedConversationNotes(
	messageId: string,
	update: (notes: ConversationNote[]) => ConversationNote[],
) {
	const entry = cache.get(messageId);
	requests.delete(messageId);
	if (!entry) return;
	const notes = update(entry.notes);
	saveConversationNotes(messageId, notes);
	for (const observe of listeners.get(messageId) ?? []) observe(notes);
}
