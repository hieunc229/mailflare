"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { ArrowRight, HelpCircle, More01 } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { useDismissible } from "@/components/use-dismissible";
import { headerButtonClass } from "@/components/page-header-utils";
import { AppIcon, ToolbarButton } from "@/design-system";
import type { MenuApp } from "@/lib/apps/availability-utils";
import type { TranslationKey } from "@/lib/i18n/types";
import { useVisibleApps } from "@/plugins/use-visible-apps";
import type { AppsMenuProps } from "./mailbox-selector-types";

const FIRST_APPS: MenuApp[] = [
	{ id: "app-email", href: "/inbox", labelKey: "apps.email", icon: "/app-icons/app-email.png", menu: true, order: 10 },
	{ id: "app-calendar", href: "/calendar", labelKey: "account.calendar", icon: "/app-icons/app-calendar.png", menu: true, order: 20 },
	{ id: "app-booking", href: "/booking", labelKey: "calendar.bookings", icon: "/app-icons/app-booking.png", menu: true, order: 30 },
	{ id: "app-drive", href: "/drive", labelKey: "account.drive", icon: "/app-icons/app-drive.png", menu: true, order: 40 },
	{ id: "app-contacts", href: "/contacts", labelKey: "navigation.contacts", icon: "/app-icons/app-contacts.png", menu: true, order: 50 },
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
				<div className="absolute right-0 top-12 z-90 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-line bg-surface p-2 shadow-2xl">
					<div className="grid grid-cols-3 gap-2">
						{items.filter((app) => app.menu).map(({ href, labelKey, icon }) => (
							<Link
								key={href}
								href={href}
								onClick={() => setOpen(false)}
								className="flex flex-col items-center rounded-xl px-1 pt-3 pb-5 text-center text-xs font-medium text-fg-body hover:bg-surface-muted"
							>
								<AppIcon src={icon} className="size-12" />
								{t(labelKey as TranslationKey)}
							</Link>
						))}
					</div>
					<hr className="my-2 border-line" />
					<a
						href="https://github.com/coworkinc/mailflare/discussions"
						target="_blank"
						rel="noopener noreferrer"
						onClick={() => setOpen(false)}
						className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-fg-body hover:bg-surface-muted"
					>
						<HelpCircle size={18} className="text-fg-secondary" />
						{t("account.support")}
						<ArrowRight size={16} aria-hidden="true" className="ml-auto text-fg-muted rtl:rotate-180" />
					</a>
				</div>
			)}
		</div>
	);
}
