"use client";

import { useEffect, useMemo, useState } from "react";
import { AUTH_SESSION_CHANGED_EVENT } from "@/lib/auth/client";
import type { MailboxOption } from "./mailbox-provider";
import { fetchMailboxSenderOptions } from "./mailbox-sender-options-utils";

export function useMailboxSenderOptions(mailboxes: MailboxOption[], enabled = true) {
	const [senderOptions, setSenderOptions] = useState<Awaited<ReturnType<typeof fetchMailboxSenderOptions>>>([]);
	useEffect(() => {
		if (!enabled || mailboxes.length === 0) return;
		let active = true;
		function load() {
			void fetchMailboxSenderOptions().then((options) => {
				if (active) setSenderOptions(options);
			}).catch(() => {});
		}
		function clear() {
			active = false;
			setSenderOptions([]);
		}
		load();
		window.addEventListener(AUTH_SESSION_CHANGED_EVENT, clear);
		window.addEventListener("mailflare:mailbox-options-changed", load);
		return () => {
			active = false;
			window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, clear);
			window.removeEventListener("mailflare:mailbox-options-changed", load);
		};
	}, [enabled, mailboxes]);
	return useMemo(() => {
		const addressesByMailbox = new Map(senderOptions.map((mailbox) => [mailbox.id, mailbox.senderAddresses]));
		return mailboxes.map((mailbox) => ({
			...mailbox,
			senderAddresses: addressesByMailbox.get(mailbox.id) ?? mailbox.senderAddresses,
		}));
	}, [mailboxes, senderOptions]);
}
