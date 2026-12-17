"use client";

import { clearSettingsCache } from "./settings-cache";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { lazy, memo, Suspense, useEffect, useMemo, useRef, useState, type ComponentType, type MouseEvent } from "react";
import { Settings } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { useSelectedMailbox } from "@/components/mailbox-provider";
import { headerButtonClass } from "@/components/page-header-utils";
import { useSettingsFilter } from "@/components/use-settings-filter";
import { Dialog, DialogContent, DialogTitle, Skeleton, ToolbarButton } from "@/design-system";
import { InboxSwitcher } from "./inbox-switcher";
import { SettingsModalContext } from "./settings-modal-context";
import { canonicalSettingsValue, getSettingsHref, parseSettingsParam, SETTINGS_PARAM, type SettingsSection } from "./settings-modal-utils";
import { SettingsNav } from "./settings-nav";
import { settingsNavSections } from "./settings-nav-utils";

const LOADERS: Record<SettingsSection, () => Promise<{ default: ComponentType }>> = {
	"appearance": () => import("@/app/(settings)/settings/appearance/page"),
	"account": () => import("@/app/(settings)/settings/account/page"),
	"inbox": () => import("@/app/(settings)/settings/inbox/page"),
	"notifications": () => import("@/app/(settings)/settings/notifications/page"),
	"import-export": () => import("@/app/(settings)/settings/import-export/page"),
	"credentials": () => import("@/app/(settings)/settings/credentials/page"),
	"mailboxes": () => import("@/app/(admin)/mailboxes/page"),
	"plugins": () => import("@/app/(settings)/settings/plugins/page"),
};
const loadMailboxPage = () => import("@/app/(admin)/mailboxes/[id]/page");

const PAGES = Object.fromEntries(
	Object.entries(LOADERS).map(([section, load]) => [section, lazy(load)]),
) as unknown as Record<SettingsSection, ComponentType>;
const MailboxPage = lazy(loadMailboxPage);

/** Shown while a page's code loads, so the switch is never a blank pane. */
function PageSkeleton() {
	return (
		<div role="status" aria-busy="true" className="space-y-4 py-4">
			<Skeleton className="h-7 w-40" />
			<Skeleton className="h-40 w-full rounded-xl" />
			<Skeleton className="h-40 w-full rounded-xl" />
		</div>
	);
}

/** One opened page. Memoized, so a tab switch re-renders only the page that appears and the one that hides. */
const KeptPage = memo(function KeptPage({ pageKey, active, sub, mailboxesBase, setRef }: { pageKey: string; active: boolean; sub?: string; mailboxesBase: string; setRef: (node: HTMLDivElement | null) => void }) {
	const mailboxId = pageKey.startsWith("mailbox:") ? pageKey.slice(8) : undefined;
	const Page = PAGES[pageKey as SettingsSection];
	const activeSub = active ? sub : undefined;
	const context = useMemo(() => ({ mailboxesBase, mailboxId, sub: activeSub }), [mailboxesBase, mailboxId, activeSub]);
	return (
		<div ref={active ? setRef : undefined} hidden={!active} className={active ? "flex flex-1 flex-col" : undefined}>
			<SettingsModalContext.Provider value={context}>
				<Suspense fallback={<PageSkeleton />}>{mailboxId ? <MailboxPage /> : <Page />}</Suspense>
			</SettingsModalContext.Provider>
		</div>
	);
});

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
	const urlValue = searchParams.get(SETTINGS_PARAM);
	// A tab click shows its page at once from here; the address catches up without the router re-rendering the page behind the modal.
	const [picked, setPicked] = useState<string | null>(null);
	const value = picked ?? urlValue;
	const open = value !== null;
	const { section, sub, mailboxId, pluginId } = parseSettingsParam(value ?? "");
	const pageKey = mailboxId ? `mailbox:${mailboxId}` : section;
	const label = t("account.settings");
	const { selectedMailbox } = useSelectedMailbox();
	const [query, setQuery] = useState("");
	const [content, setContent] = useState<HTMLDivElement | null>(null);
	const scroller = useRef<HTMLDivElement>(null);
	// Pages already opened stay mounted (hidden) until the modal closes, so going back is instant and keeps their loaded data.
	const mailboxKey = selectedMailbox?.id ?? "";
	const [visited, setVisited] = useState<{ mailbox: string; keys: string[] }>({ mailbox: mailboxKey, keys: [] });
	const mailboxesBase = getSettingsHref(pathname, search, "mailboxes");
	const keys = open ? [...new Set([...(visited.mailbox === mailboxKey ? visited.keys : []), pageKey])] : [];
	const needle = query.trim().toLocaleLowerCase();
	const pageLabelKey = settingsNavSections.flatMap((group) => group.items).find((item) => item.href === `/settings/${section}`)?.labelKey;
	// Searching for the page's own name keeps the whole page.
	const searchedPageName = needle !== "" && pageLabelKey !== undefined && t(pageLabelKey).toLocaleLowerCase().includes(needle);
	const noMatch = useSettingsFilter(content, query, searchedPageName);

	useEffect(() => {
		// eslint-disable-next-line react-hooks/set-state-in-effect -- keeps the visited pages in step with open and the current page.
		if (!open) setVisited((current) => (current.keys.length ? { mailbox: mailboxKey, keys: [] } : current));
		else setVisited((current) => {
			const base = current.mailbox === mailboxKey ? current.keys : [];
			return base.includes(pageKey) ? current : { mailbox: mailboxKey, keys: [...base, pageKey] };
		});
	}, [open, pageKey, mailboxKey]);

	// eslint-disable-next-line react-hooks/set-state-in-effect -- clears the pick when the address changes.
	useEffect(() => setPicked(null), [urlValue]);

	/** Opens a link to another settings page without a router round trip. */
	function onClickCapture(event: MouseEvent<HTMLElement>) {
		if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		const link = (event.target as Element).closest("a[href]");
		if (!link || link.getAttribute("target") === "_blank") return;
		const url = new URL(link.getAttribute("href") ?? "", window.location.href);
		const next = url.searchParams.get(SETTINGS_PARAM);
		if (url.origin !== window.location.origin || url.pathname !== pathname || next === null) return;
		event.preventDefault();
		setPicked(next);
		window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
	}

	useEffect(() => {
		scroller.current?.scrollTo({ top: 0 });
	}, [pageKey]);

	useEffect(() => {
		// An old section name in the address (`?settings=mcp-credentials`) moves to its new one.
		if (value === null) return;
		const canonical = canonicalSettingsValue(value);
		if (canonical !== value) router.replace(getSettingsHref(pathname, search, canonical), { scroll: false });
	}, [value, pathname, search, router]);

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
			<Dialog open={open} onOpenChange={(next) => { if (next) return; setQuery(""); setPicked(null); clearSettingsCache(); router.replace(getSettingsHref(pathname, search, null), { scroll: false }); }}>
				<DialogContent aria-describedby={undefined} onClickCapture={onClickCapture} className="flex h-5/6 w-11/12 max-w-5xl flex-col overflow-hidden bg-canvas p-0 max-md:h-dvh max-md:max-h-none max-md:w-full max-md:max-w-none max-md:rounded-none max-md:pt-[env(safe-area-inset-top)] max-md:pb-[env(safe-area-inset-bottom)]" closeClassName="z-20 max-md:top-[calc(env(safe-area-inset-top)+1rem)]">
					<DialogTitle className="sr-only">{label}</DialogTitle>
					<div className="flex min-h-0 flex-1 flex-col md:flex-row">
						<SettingsNav section={pluginId ? `plugins/${pluginId}` : sub ? `${section}/${sub}` : section} getHref={(next) => getSettingsHref(pathname, search, next)} query={query} onQueryChange={setQuery} account={<InboxSwitcher />} />
						<div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
							<div ref={scroller} data-settings-content="" className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6 md:px-6">
								<div className="mx-auto flex min-h-full w-full max-w-3xl flex-col">
									{keys.map((key) => (
										<KeptPage key={`${mailboxKey}:${key}`} pageKey={key} active={key === pageKey} sub={sub} mailboxesBase={mailboxesBase} setRef={setContent} />
									))}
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
