"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import * as icons from "@/components/icons";
import { ArrowRight, HelpCircle, More01, Puzzle } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { useDismissible } from "@/components/use-dismissible";
import { headerButtonClass } from "@/components/page-header-utils";
import { ToolbarButton } from "@/design-system";
import type { MenuApp } from "@/lib/apps/availability-utils";
import type { TranslationKey } from "@/lib/i18n/types";
import { useVisibleApps } from "@/plugins/use-visible-apps";
import type { AppsMenuProps } from "./mailbox-selector-types";

const FIRST_APPS: MenuApp[] = [
	{ id: "app-email", href: "/inbox", labelKey: "apps.email", icon: "Inbox", order: 10 },
	{ id: "app-calendar", href: "/calendar", labelKey: "account.calendar", icon: "CalendarDays", order: 20 },
	{ id: "app-booking", href: "/booking", labelKey: "calendar.bookings", icon: "CalendarClock", order: 30 },
	{ id: "app-drive", href: "/drive", labelKey: "account.drive", icon: "HardDrive", order: 40 },
	{ id: "app-contacts", href: "/contacts", labelKey: "navigation.contacts", icon: "UsersRound", order: 50 },
];

export function AppsMenu({ user }: AppsMenuProps) {
	const { t } = useLanguage();
	const [open, setOpen] = useState(false);
	const ref = useRef<HTMLDivElement>(null);
	useDismissible(open, () => setOpen(false), ref);

	const visible = useVisibleApps(user?.id);
	// Every app registers its own entry (link, name, icon, order in its package.json), and the installation sends the
	// ones that are on for this account. Until that answer arrives the menu shows the five apps it always had.
	const items: MenuApp[] = visible ?? FIRST_APPS.filter((app) => (app.id === "app-calendar" || app.id === "app-booking" ? user?.calendarEnabled !== false : app.id === "app-drive" ? user?.driveEnabled !== false : true));

	return (
		<div ref={ref} className="relative">
			<ToolbarButton label={t("account.openApps")} icon={<More01 strokeWidth={5} size={20} />} className={headerButtonClass} onClick={() => setOpen((value) => !value)} aria-expanded={open} />
			{open && (
				<div className="absolute right-0 top-12 z-90 w-56 rounded-2xl border border-neutral-200 bg-white p-2 shadow-2xl shadow-neutral-900/20">
					{items.map(({ href, labelKey, icon }) => {
						const Icon = (icons as unknown as Record<string, typeof Puzzle | undefined>)[icon] ?? Puzzle;
						return (
						<Link
							key={href}
							href={href}
							onClick={() => setOpen(false)}
							className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-neutral-700 hover:bg-[#f2f6fc]"
						>
							<Icon size={18} className="text-neutral-600" />
							{t(labelKey as TranslationKey)}
						</Link>
						);
					})}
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
