"use client";

import { useState } from "react";
import { Check, ChevronDown, UsersRound } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { useSelectedMailbox, type MailboxOption } from "@/components/mailbox-provider";
import { ProgressiveAvatarImage } from "@/components/progressive-avatar-image";
import { getAccountInitial, getMailboxAddress, getMailboxName } from "@/components/mailbox-selector-utils";
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/design-system";
import { getAvatarColorStyle } from "@/lib/avatar-colors";
import { cn } from "@/lib/utils";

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

function InboxLabel({ mailbox, textClassName }: { mailbox: MailboxOption; textClassName?: string }) {
	const { t } = useLanguage();
	return (
		<>
			<InboxAvatar mailbox={mailbox} />
			<div className={cn("min-w-0 flex-1 text-left", textClassName)}>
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

	if (!selectedMailbox) return null;

	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				{/* Only the avatar until hovered, focused or open; then it grows leftwards over the page. */}
				<Button type="button" variant="outline" aria-label={t("settings.account.switchInbox")} className="group absolute right-0 top-0 h-10 w-max max-w-45 flex-row-reverse gap-2 rounded-full border-transparent bg-transparent px-1 hover:border-neutral-200 hover:bg-white hover:shadow-md focus-visible:border-neutral-200 focus-visible:bg-white data-[state=open]:border-neutral-200 data-[state=open]:bg-white data-[state=open]:shadow-md">
					<InboxLabel mailbox={selectedMailbox} textClassName="hidden group-hover:block group-focus-visible:block group-data-[state=open]:block" />
					<ChevronDown className="ml-1 hidden h-4 w-4 shrink-0 text-fg-muted group-hover:block group-focus-visible:block group-data-[state=open]:block" />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent variant="raised" className="w-72">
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
