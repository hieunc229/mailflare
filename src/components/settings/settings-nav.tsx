"use client";

import Link from "next/link";
import { useLanguage } from "@/components/language-provider";
import { useCurrentUser } from "@/hooks/use-current-user";
import { cn } from "@/lib/utils";
import { isActiveSettingsPath, settingsNavSections } from "./settings-nav-utils";

export function SettingsNav({ section: activeSection, getHref }: { section: string; getHref: (section: string) => string }) {
	const { t } = useLanguage();
	const user = useCurrentUser();
	const canManageMailboxes = user?.canManageMailboxes === true;
	const sections = settingsNavSections.map((section) => ({
		...section,
		items: section.items.filter((item) => !item.requiresMailboxAccess || canManageMailboxes),
	}));

	return (
		<div className="flex shrink-0 gap-4 overflow-x-auto py-3 pl-4 pr-14 md:w-56 md:flex-col md:gap-7 md:overflow-y-auto md:px-4 md:pb-6 md:pt-14">
			{sections.map((section) => (
				<div key={section.labelKey} className="shrink-0 md:space-y-3">
					<h2 className="hidden px-4 text-xs font-semibold uppercase tracking-wide text-fg-muted md:block">
						{t(section.labelKey)}
					</h2>
					<nav aria-label={t(section.labelKey)} className="flex gap-px md:flex-col">
						{section.items.map((item) => {
							const active = isActiveSettingsPath(`/settings/${activeSection}`, item.href);
							return (
								<Link
									key={item.href}
									href={getHref(item.href.replace("/settings/", ""))}
									replace
									scroll={false}
									aria-current={active ? "page" : undefined}
									className={cn(
										"block whitespace-nowrap rounded-full px-4 py-1.5 text-sm font-medium transition-colors",
										active
											? "bg-accent-selected text-accent-strong"
											: "text-fg-secondary hover:bg-surface hover:text-fg",
									)}
								>
									{t(item.labelKey)}
								</Link>
							);
						})}
					</nav>
				</div>
			))}
		</div>
	);
}
