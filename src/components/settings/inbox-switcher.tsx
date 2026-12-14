"use client";

import { useState, useEffect } from "react";
import { Check, ChevronDown, UsersRound } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { useSelectedMailbox, type MailboxOption } from "@/components/mailbox-provider";
import { ProgressiveAvatarImage } from "@/components/progressive-avatar-image";
import { getAccountInitial, getMailboxAddress, getMailboxName } from "@/components/mailbox-selector-utils";
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/design-system";
import { getAvatarColorStyle } from "@/lib/avatar-colors";

function InboxAvatar({ mailbox }: { mailbox: MailboxOption }) {
	const name = getMailboxName(mailbox);
	const [failedId, setFailedId] = useState<string | null>(null);

	if (mailbox.hasAvatar && failedId !== mailbox.id) {
		return (
			<ProgressiveAvatarImage
				src={`/api/mailboxes/${mailbox.id}/avatar`}
				alt={name}
				className="h-8 w-8 shrink-0 rounded-full border border-neutral-200 object-cover"
				onError={() => setFailedId(mailbox.id)}
			/>
		);
	}

	return (
		<div
			className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600 text-sm font-semibold text-white"
			style={getAvatarColorStyle(getMailboxAddress(mailbox))}
			aria-hidden="true"
		>
			{getAccountInitial(name)}
		</div>
	);
}

function InboxLabel({ mailbox }: { mailbox: MailboxOption }) {
	const { t } = useLanguage();
	return (
		<>
			<InboxAvatar mailbox={mailbox} />
			<div className="min-w-0 flex-1 text-left">
				<div className="flex items-center gap-1.5">
					<p className="truncate text-sm font-semibold leading-4 text-fg">{getMailboxName(mailbox)}</p>
					{mailbox.type === "shared" && (
						<span title={t("account.sharedInbox")} aria-label={t("account.sharedInbox")} className="shrink-0 text-blue-600">
							<UsersRound className="h-3.5 w-3.5" />
						</span>
					)}
				</div>
				<p className="truncate text-xs font-normal text-fg-muted">{getMailboxAddress(mailbox)}</p>
			</div>
		</>
	);
}

/** Picks the account the settings apply to. It is the same selection as the app's account switcher. */
export function InboxSwitcher() {
	const { t } = useLanguage();
	const { selectedMailbox, setSelectedMailbox, mailboxes } = useSelectedMailbox();

	// Settings are about one inbox; with all inboxes shown, start at the primary one.
	useEffect(() => {
		const primary = mailboxes.find((mailbox) => mailbox.isPrimary) ?? mailboxes[0];
		if (!selectedMailbox && primary) setSelectedMailbox(primary);
	}, [mailboxes, selectedMailbox, setSelectedMailbox]);

	if (!selectedMailbox) return null;

	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button type="button" variant="outline" aria-label={t("settings.account.switchInbox")} className="h-auto w-full justify-start gap-2 rounded-xl px-2 py-2">
					<InboxLabel mailbox={selectedMailbox} />
					<ChevronDown className="h-4 w-4 shrink-0 text-fg-muted" />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent variant="raised" side="top" align="start" className="w-72">
				{mailboxes.map((mailbox) => (
					<DropdownMenuItem key={mailbox.id} onSelect={() => setSelectedMailbox(mailbox)} aria-current={mailbox.id === selectedMailbox.id}>
						<InboxLabel mailbox={mailbox} />
						{mailbox.id === selectedMailbox.id && <Check className="h-4 w-4 shrink-0 text-accent-strong" />}
					</DropdownMenuItem>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
