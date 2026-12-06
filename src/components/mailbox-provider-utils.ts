import { authFetch, getClientSessionToken } from "@/lib/auth/client";
import type { MailboxOption } from "./mailbox-provider";

import type { MailboxOptionsCache } from "./mailbox-provider-types";

const mailboxOptions = new Map<string, MailboxOptionsCache>();
export const SELECTED_MAILBOX_STORAGE_KEY = "selected-mailbox-id";
export const MAILBOX_OPTIONS_CHANGED_EVENT = "mailflare:mailbox-options-changed";

/**
 * The primary mailbox is the one at the account address; it is the only mailbox
 * whose name and avatar follow the profile.
 */
export function isIdentityMailbox(mailbox: Pick<MailboxOption, "type" | "isPrimary">): boolean {
	return mailbox.type === "personal" && !!mailbox.isPrimary;
}

export function clearMailboxesCache() {
	mailboxOptions.clear();
	if (typeof window !== "undefined") window.dispatchEvent(new Event(MAILBOX_OPTIONS_CHANGED_EVENT));
}

export function clearMailboxClientState() {
	clearMailboxesCache();
	if (typeof window !== "undefined") {
		localStorage.removeItem(SELECTED_MAILBOX_STORAGE_KEY);
	}
}

export async function fetchMailboxOptions(force = false, selectionOnly = false): Promise<MailboxOption[]> {
	const key = JSON.stringify([getClientSessionToken(), selectionOnly]);
	const options: MailboxOptionsCache = mailboxOptions.get(key) ?? {};
	if (options.request) return options.request;
	if (!force && options.cached) return options.cached;
	const request = authFetch(selectionOnly ? "/api/mailboxes?view=selection" : "/api/mailboxes")
		.then((response) => {
			if (response.ok === false) throw new Error("Unable to load mailboxes");
			return response.json() as Promise<{ mailboxes?: MailboxOption[] }>;
		})
		.then(({ mailboxes = [] }) => {
			options.cached = mailboxes;
			return mailboxes;
		})
		.finally(() => {
			options.request = undefined;
		});
	options.request = request;
	mailboxOptions.set(key, options);
	return request;
}
