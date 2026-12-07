"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { lazy, Suspense, useEffect, type ComponentType } from "react";
import { Settings } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { headerButtonClass } from "@/components/page-header-utils";
import { Dialog, DialogContent, DialogTitle, ToolbarButton } from "@/design-system";
import { SettingsModalContext } from "./settings-modal-context";
import { getSettingsHref, parseSettingsParam, SETTINGS_PARAM, type SettingsSection } from "./settings-modal-utils";
import { SettingsNav } from "./settings-nav";

const LOADERS: Record<SettingsSection, () => Promise<{ default: ComponentType }>> = {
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
export function SettingsModal() {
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

	useEffect(() => {
		// Safari has no requestIdleCallback.
		if (typeof window.requestIdleCallback !== "function") {
			const timer = window.setTimeout(preloadPages, 2_000);
			return () => window.clearTimeout(timer);
		}
		const handle = window.requestIdleCallback(preloadPages);
		return () => window.cancelIdleCallback(handle);
	}, []);

	return (
		<>
			<ToolbarButton label={label} icon={<Settings className="h-5 w-5" />} className={headerButtonClass} onClick={() => router.push(getSettingsHref(pathname, search, "account"), { scroll: false })} aria-haspopup="dialog" aria-expanded={open} />
			<Dialog open={open} onOpenChange={(next) => { if (!next) router.replace(getSettingsHref(pathname, search, null), { scroll: false }); }}>
				<DialogContent aria-describedby={undefined} className="flex h-5/6 w-11/12 max-w-5xl flex-col overflow-hidden bg-canvas p-0">
					<DialogTitle className="sr-only">{label}</DialogTitle>
					<div className="flex min-h-0 flex-1 flex-col md:flex-row-reverse">
						<SettingsNav section={section} getHref={(next) => getSettingsHref(pathname, search, next)} />
						<div key={value} className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6 md:px-6">
							<div className="mx-auto w-full max-w-3xl">
								<SettingsModalContext.Provider value={{ mailboxesBase: getSettingsHref(pathname, search, "mailboxes"), mailboxId }}>
									<Suspense fallback={null}>{mailboxId ? <MailboxPage /> : <Page />}</Suspense>
								</SettingsModalContext.Provider>
							</div>
						</div>
					</div>
				</DialogContent>
			</Dialog>
		</>
	);
}
