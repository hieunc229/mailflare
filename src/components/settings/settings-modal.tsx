"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { lazy, Suspense, useEffect, useState, type ComponentType } from "react";
import { Settings } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { useSelectedMailbox } from "@/components/mailbox-provider";
import { headerButtonClass } from "@/components/page-header-utils";
import { useSettingsFilter } from "@/components/use-settings-filter";
import { Dialog, DialogContent, DialogTitle, ToolbarButton } from "@/design-system";
import { InboxSwitcher } from "./inbox-switcher";
import { SettingsModalContext } from "./settings-modal-context";
import { getSettingsHref, parseSettingsParam, SETTINGS_PARAM, type SettingsSection } from "./settings-modal-utils";
import { SettingsNav } from "./settings-nav";
import { settingsNavSections } from "./settings-nav-utils";

const LOADERS: Record<SettingsSection, () => Promise<{ default: ComponentType }>> = {
	"appearance": () => import("@/app/(settings)/settings/appearance/page"),
	"account": () => import("@/app/(settings)/settings/account/page"),
	"inbox": () => import("@/app/(settings)/settings/inbox/page"),
	"security": () => import("@/app/(settings)/settings/security/page"),
	"api-keys": () => import("@/app/(settings)/settings/api-keys/page"),
	"app-passwords": () => import("@/app/(settings)/settings/app-passwords/page"),
	"mcp-credentials": () => import("@/app/(settings)/settings/mcp-credentials/page"),
	"rules": () => import("@/app/(settings)/settings/rules/page"),
	"mailboxes": () => import("@/app/(admin)/mailboxes/page"),
	"import": () => import("@/app/(settings)/settings/import/page"),
	"export": () => import("@/app/(settings)/settings/export/page"),
};
const loadMailboxPage = () => import("@/app/(admin)/mailboxes/[id]/page");

const PAGES = Object.fromEntries(
	Object.entries(LOADERS).map(([section, load]) => [section, lazy(load)]),
) as unknown as Record<SettingsSection, ComponentType>;
const MailboxPage = lazy(loadMailboxPage);

/** Fetches the page code after the inbox is up, so opening settings does not wait on the network. */
function preloadPages() {
	for (const load of [...Object.values(LOADERS), loadMailboxPage]) void load().catch(() => undefined);
}

/** Header button plus the settings modal, opened by the `?settings=` query parameter. */
export function SettingsModal({ hideButton = false }: { hideButton?: boolean }) {
	const { t } = useLanguage();
	const router = useRouter();
	const pathname = usePathname();
	const searchParams = useSearchParams();
	const search = searchParams.toString();
	const value = searchParams.get(SETTINGS_PARAM);
	const open = value !== null;
	const { section, mailboxId } = parseSettingsParam(value ?? "");
	const Page = PAGES[section];
	const label = t("account.settings");
	const { selectedMailbox } = useSelectedMailbox();
	const [query, setQuery] = useState("");
	const [content, setContent] = useState<HTMLDivElement | null>(null);
	const needle = query.trim().toLocaleLowerCase();
	const pageLabelKey = settingsNavSections.flatMap((group) => group.items).find((item) => item.href === `/settings/${section}`)?.labelKey;
	// Searching for the page's own name keeps the whole page.
	const searchedPageName = needle !== "" && pageLabelKey !== undefined && t(pageLabelKey).toLocaleLowerCase().includes(needle);
	const noMatch = useSettingsFilter(content, query, searchedPageName);

	useEffect(() => {
		// A screen with no settings button (the Launcher) stays light and loads a page when it is opened.
		if (hideButton) return;
		// Safari has no requestIdleCallback.
		if (typeof window.requestIdleCallback !== "function") {
			const timer = window.setTimeout(preloadPages, 2_000);
			return () => window.clearTimeout(timer);
		}
		const handle = window.requestIdleCallback(preloadPages);
		return () => window.cancelIdleCallback(handle);
	}, [hideButton]);

	return (
		<>
			{!hideButton && <ToolbarButton label={label} icon={<Settings className="h-5 w-5" />} className={headerButtonClass} onClick={() => router.push(getSettingsHref(pathname, search, "appearance"), { scroll: false })} aria-haspopup="dialog" aria-expanded={open} />}
			<Dialog open={open} onOpenChange={(next) => { if (next) return; setQuery(""); router.replace(getSettingsHref(pathname, search, null), { scroll: false }); }}>
				<DialogContent aria-describedby={undefined} className="flex h-5/6 w-11/12 max-w-5xl flex-col overflow-hidden bg-surface p-0 max-md:h-dvh max-md:max-h-none max-md:w-full max-md:max-w-none max-md:rounded-none max-md:pt-[env(safe-area-inset-top)] max-md:pb-[env(safe-area-inset-bottom)]" closeClassName="max-md:top-[calc(env(safe-area-inset-top)+1rem)]">
					<DialogTitle className="sr-only">{label}</DialogTitle>
					<div className="flex min-h-0 flex-1 flex-col md:flex-row">
						<SettingsNav section={section} getHref={(next) => getSettingsHref(pathname, search, next)} query={query} onQueryChange={setQuery} mobileAccount={<InboxSwitcher />} />
						<div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
							<div className="absolute right-14 top-4 z-20 h-10 w-10 max-md:hidden">
								<InboxSwitcher />
							</div>
							<div key={`${value}:${selectedMailbox?.id}`} ref={setContent} data-settings-content="" className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6 md:pl-6 md:pr-14">
								<div className="mx-auto w-full max-w-3xl">
									<SettingsModalContext.Provider value={{ mailboxesBase: getSettingsHref(pathname, search, "mailboxes"), mailboxId }}>
										<Suspense fallback={null}>{mailboxId ? <MailboxPage /> : <Page />}</Suspense>
									</SettingsModalContext.Provider>
									{noMatch && <p role="status" className="py-6 text-sm text-fg-muted">{t("admin.searchNoMatch")}</p>}
								</div>
							</div>
						</div>
					</div>
				</DialogContent>
			</Dialog>
		</>
	);
}
