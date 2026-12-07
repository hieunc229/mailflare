"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { ArrowRight, CalendarClock, CalendarDays, HardDrive, HelpCircle, Inbox, More01, UsersRound } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { useDismissible } from "@/components/use-dismissible";
import { headerButtonClass } from "@/components/page-header-utils";
import { ToolbarButton } from "@/design-system";
import type { AppsMenuProps } from "./mailbox-selector-types";

export function AppsMenu({ user }: AppsMenuProps) {
	const { t } = useLanguage();
	const [open, setOpen] = useState(false);
	const ref = useRef<HTMLDivElement>(null);
	useDismissible(open, () => setOpen(false), ref);

	const items = [
		{ href: "/inbox", label: t("navigation.inbox"), icon: Inbox, show: true },
		{ href: "/calendar", label: t("account.calendar"), icon: CalendarDays, show: user?.calendarEnabled !== false },
		{ href: "/booking", label: t("calendar.bookings"), icon: CalendarClock, show: user?.calendarEnabled !== false },
		{ href: "/drive", label: t("account.drive"), icon: HardDrive, show: user?.driveEnabled !== false },
		{ href: "/contacts", label: t("navigation.contacts"), icon: UsersRound, show: true },
	].filter((item) => item.show);

	return (
		<div ref={ref} className="relative">
			<ToolbarButton label={t("account.openApps")} icon={<More01 strokeWidth={5} size={20} />} className={headerButtonClass} onClick={() => setOpen((value) => !value)} aria-expanded={open} />
			{open && (
				<div className="absolute right-0 top-12 z-90 w-56 rounded-2xl border border-neutral-200 bg-white p-2 shadow-2xl shadow-neutral-900/20">
					{items.map(({ href, label, icon: Icon }) => (
						<Link
							key={href}
							href={href}
							onClick={() => setOpen(false)}
							className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-neutral-700 hover:bg-[#f2f6fc]"
						>
							<Icon size={18} className="text-neutral-600" />
							{label}
						</Link>
					))}
					<hr className="my-2 border-line" />
					<a
						href="https://github.com/hieunc229/mailflare/discussions"
						target="_blank"
						rel="noopener noreferrer"
						onClick={() => setOpen(false)}
						className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-neutral-700 hover:bg-[#f2f6fc]"
					>
						<HelpCircle size={18} className="text-neutral-600" />
						{t("account.support")}
						<ArrowRight size={16} aria-hidden="true" className="ml-auto text-fg-muted rtl:rotate-180" />
					</a>
				</div>
			)}
		</div>
	);
}
