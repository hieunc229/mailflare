import { AUTH_SESSION_CHANGED_EVENT, authFetch } from "@/lib/auth/client";
import type { MailboxSenderOption } from "./mailbox-provider-types";

let cached: MailboxSenderOption[] | undefined;
let pending: Promise<MailboxSenderOption[]> | undefined;

export function clearMailboxSenderOptions() {
	cached = undefined;
	pending = undefined;
}

if (typeof window !== "undefined") {
	window.addEventListener(AUTH_SESSION_CHANGED_EVENT, clearMailboxSenderOptions);
	window.addEventListener("mailflare:mailbox-options-changed", clearMailboxSenderOptions);
}

export function fetchMailboxSenderOptions(): Promise<MailboxSenderOption[]> {
	if (cached) return Promise.resolve(cached);
	if (pending) return pending;
	const request = authFetch("/api/mailboxes?view=senders").then(async (response) => {
		if (!response.ok) throw new Error("Unable to load sender addresses");
		const { mailboxes = [] } = await response.json() as { mailboxes?: MailboxSenderOption[] };
		if (pending !== request) throw new Error("Sender addresses changed");
		cached = mailboxes;
		return mailboxes;
	}).finally(() => {
		if (pending === request) pending = undefined;
	});
	pending = request;
	return request;
}
