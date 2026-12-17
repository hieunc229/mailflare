"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { matchesPageSearch } from "@/components/admin-search-utils";
import { Bell, ChevronDown, Download, Puzzle, Inbox, KeyRound, Mail, Palette, Search, UserRound } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { IconButton, Input } from "@/design-system";
import { useCurrentUser } from "@/hooks/use-current-user";
import { cn } from "@/lib/utils";
import { isActiveSettingsPath, settingsNavSections } from "./settings-nav-utils";
import { usePluginSettingsPages } from "@/plugins/plugin-slot";
import { useSendAsEnabled } from "./send-as-settings";

const ICONS: Record<string, typeof Search> = {
	"/settings/appearance": Palette,
	"/settings/inbox": Inbox,
	"/settings/account": UserRound,
	"/settings/notifications": Bell,
	"/settings/import-export": Download,
	"/settings/credentials": KeyRound,
	"/settings/mailboxes": Mail,
};

export function SettingsNav({ section: activeSection, getHref, query, onQueryChange, account }: { section: string; getHref: (section: string) => string; query: string; onQueryChange: (query: string) => void; account?: ReactNode }) {
	const { t } = useLanguage();
	const user = useCurrentUser();
	// Which menu items with sub pages the user opened or closed by hand; the others follow the active page.
	const [toggled, setToggled] = useState<Record<string, boolean>>({});
	const sendAsEnabled = useSendAsEnabled();
	// Opening a page with sub pages opens its menu, and it stays open until its chevron is clicked.
	useEffect(() => {
		const item = settingsNavSections.flatMap((section) => section.items).find((entry) => entry.children?.length && isActiveSettingsPath(`/settings/${activeSection}`, entry.href));
		// eslint-disable-next-line react-hooks/set-state-in-effect -- opens the menu of the page being shown.
		if (item) setToggled((current) => (current[item.href] === undefined ? { ...current, [item.href]: true } : current));
	}, [activeSection]);
	const canManageMailboxes = user?.canManageMailboxes === true;
	const pluginPages = usePluginSettingsPages().filter((page) => page.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
	const sections = settingsNavSections.map((section) => ({
		...section,
		items: section.items.filter((item) => (!item.requiresMailboxAccess || canManageMailboxes) && matchesPageSearch(query, item.searchPrefixes, [t(item.labelKey), t(section.labelKey)], t)),
	})).filter((section) => section.items.length > 0);

	return (
		<div className="flex min-h-0 shrink-0 flex-col md:w-62 md:pt-4">
			<div className="relative pl-4 pr-14 pt-3 md:px-4 md:pt-0">
				<Search aria-hidden="true" className="pointer-events-none absolute left-7 md:left-7 top-1/2 mt-1.5 h-4 w-4 -translate-y-1/2 text-fg-muted md:mt-0" />
				<Input type="search" value={query} onChange={(event) => onQueryChange(event.target.value)} aria-label={t("admin.search")} placeholder={t("common.search")} className="bg-surface pl-9" />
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
								const base = item.href.replace("/settings/", "");
								// A page with its own main screen lists it first, as General.
								const children = [...(item.mainPage && item.children?.length ? [{ id: "", labelKey: "settings.nav.general" as const }] : []), ...(item.children ?? [])].filter((child) => !("requiresSendAs" in child && child.requiresSendAs) || sendAsEnabled);
								const childPath = (id: string) => (id ? `${base}/${id}` : base);
								const expanded = toggled[item.href] ?? active;
								const activeChild = children.find((child) => activeSection === childPath(child.id)) ?? (active ? children[0] : undefined);
								return (
									<div key={item.href} className="flex gap-px md:flex-col md:gap-0">
										<div className="relative flex items-center">
											<Link
												href={getHref(item.href.replace("/settings/", ""))}
												replace
												scroll={false}
												aria-current={active && !activeChild ? "page" : undefined}
												className={cn(
													"flex flex-1 items-center gap-2 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition-colors",
													active && !activeChild ? "bg-accent-selected" : "hover:bg-surface-muted",
													children.length > 0 && "md:pr-9",
												)}
											>
												<Icon aria-hidden="true" weight={active ? "fill" : undefined} className="h-4 w-4 shrink-0" />
												{t(item.labelKey)}
											</Link>
											{children.length > 0 && (
												<IconButton
													aria-label={t(item.labelKey)}
													aria-expanded={expanded}
													className={cn("absolute right-2 hidden p-1 hover:bg-transparent hover:text-fg md:inline-flex", active ? "text-fg" : "text-fg-muted opacity-60")}
													onClick={() => setToggled((current) => ({ ...current, [item.href]: !expanded }))}
												>
													<ChevronDown aria-hidden="true" className={cn("h-3 w-3 transition-transform", !expanded && "-rotate-90")} />
												</IconButton>
											)}
										</div>
										{expanded && children.map((child, index) => {
											const childActive = activeChild?.id === child.id;
											return (
												<Link
													key={child.id || "general"}
													href={getHref(childPath(child.id))}
													replace
													scroll={false}
													aria-current={childActive ? "page" : undefined}
													className={cn(
														"flex items-center gap-2 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition-colors",
														childActive ? "bg-accent-selected" : "hover:bg-surface-muted",
													)}
												>
													<span aria-hidden="true" className="relative -my-1.5 flex w-4 shrink-0 items-center justify-center self-stretch max-md:hidden">
														<span className="absolute left-1/2 top-0 h-1/2 w-px -translate-x-1/2 bg-line" />
														{index < children.length - 1 && <span className="absolute bottom-0 left-1/2 h-1/2 w-px -translate-x-1/2 bg-line" />}
														<span className={cn("relative size-[5px] rounded-full", childActive ? "bg-current" : "bg-line")} />
													</span>
													{t(child.labelKey)}
												</Link>
											);
										})}
									</div>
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
