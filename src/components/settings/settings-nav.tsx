"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { matchesPageSearch } from "@/components/admin-search-utils";
import { Puzzle, Bot, Download, Inbox, KeyRound, LockKeyhole, Mail, Palette, Route, Search, ShieldCheck, Upload, UserRound } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { Input } from "@/design-system";
import { useCurrentUser } from "@/hooks/use-current-user";
import { cn } from "@/lib/utils";
import { isActiveSettingsPath, settingsNavSections } from "./settings-nav-utils";
import { usePluginSettingsPages } from "@/plugins/plugin-slot";

const ICONS: Record<string, typeof Search> = {
	"/settings/appearance": Palette,
	"/settings/inbox": Inbox,
	"/settings/account": UserRound,
	"/settings/security": ShieldCheck,
	"/settings/api-keys": KeyRound,
	"/settings/app-passwords": LockKeyhole,
	"/settings/mcp-credentials": Bot,
	"/settings/rules": Route,
	"/settings/mailboxes": Mail,
	"/settings/import": Upload,
	"/settings/export": Download,
};

export function SettingsNav({ section: activeSection, getHref, query, onQueryChange, account }: { section: string; getHref: (section: string) => string; query: string; onQueryChange: (query: string) => void; account?: ReactNode }) {
	const { t } = useLanguage();
	const user = useCurrentUser();
	const canManageMailboxes = user?.canManageMailboxes === true;
	const pluginPages = usePluginSettingsPages().filter((page) => page.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
	const sections = settingsNavSections.map((section) => ({
		...section,
		items: section.items.filter((item) => (!item.requiresMailboxAccess || canManageMailboxes) && matchesPageSearch(query, item.searchPrefixes, [t(item.labelKey), t(section.labelKey)], t)),
	})).filter((section) => section.items.length > 0);

	return (
		<div className="flex min-h-0 shrink-0 flex-col md:w-56 md:pt-4">
			<div className="relative pl-4 pr-14 pt-3 md:pl-7 md:pr-4 md:pt-0">
				<Search aria-hidden="true" className="pointer-events-none absolute left-7 md:left-10 top-1/2 mt-1.5 h-4 w-4 -translate-y-1/2 text-fg-muted md:mt-0" />
				<Input type="search" value={query} onChange={(event) => onQueryChange(event.target.value)} aria-label={t("admin.search")} placeholder={t("common.search")} className="pl-9" />
			</div>
			<div className="flex min-h-0 items-center md:flex-1 md:flex-col md:items-stretch">
			<div className="flex min-h-0 min-w-0 flex-1 gap-4 overflow-x-auto py-3 pl-4 pr-2 md:flex-col md:gap-7 md:overflow-y-auto md:px-4 md:pb-6 md:pt-6">
				{sections.map((section) => (
					<div key={section.labelKey} className="shrink-0 md:space-y-3">
						<h2 className="hidden px-3 text-sm font-semibold text-fg-muted md:block">
							{t(section.labelKey)}
						</h2>
						<nav aria-label={t(section.labelKey)} className="flex gap-px md:flex-col">
							{section.items.map((item) => {
								const active = isActiveSettingsPath(`/settings/${activeSection}`, item.href);
								const Icon = ICONS[item.href];
								return (
									<Link
										key={item.href}
										href={getHref(item.href.replace("/settings/", ""))}
										replace
										scroll={false}
										aria-current={active ? "page" : undefined}
										className={cn(
											"flex items-center gap-2 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition-colors",
											active ? "bg-accent-selected" : "hover:bg-surface-muted",
										)}
									>
										<Icon aria-hidden="true" weight={active ? "fill" : undefined} className="h-4 w-4 shrink-0" />
										{t(item.labelKey)}
									</Link>
								);
							})}
						</nav>
					</div>
				))}
				{pluginPages.length > 0 && (
					<div className="shrink-0 md:space-y-3">
						<h2 className="hidden px-3 text-sm font-semibold text-fg-muted md:block">{t("admin.nav.plugins")}</h2>
						<nav aria-label={t("admin.nav.plugins")} className="flex gap-px md:flex-col">
							{pluginPages.map((page) => {
								const active = activeSection === `plugins/${page.id}`;
								return (
									<Link
										key={page.id}
										href={getHref(`plugins/${page.id}`)}
										replace
										scroll={false}
										aria-current={active ? "page" : undefined}
										className={cn(
											"flex items-center gap-2 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition-colors",
											active ? "bg-accent-selected" : "hover:bg-surface-muted",
										)}
									>
										<Puzzle aria-hidden="true" weight={active ? "fill" : undefined} className="h-4 w-4 shrink-0" />
										{page.title}
									</Link>
								);
							})}
						</nav>
					</div>
				)}
			</div>
			</div>
			<div className="shrink-0 px-4 pb-3 md:pb-4 md:pt-2">{account}</div>
		</div>
	);
}
