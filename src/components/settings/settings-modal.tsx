"use client";

import AccountPage from "@/app/(settings)/settings/account/page";
import InboxPage from "@/app/(settings)/settings/inbox/page";
import SecurityPage from "@/app/(settings)/settings/security/page";
import ApiKeysPage from "@/app/(settings)/settings/api-keys/page";
import AppPasswordsPage from "@/app/(settings)/settings/app-passwords/page";
import McpCredentialsPage from "@/app/(settings)/settings/mcp-credentials/page";
import RulesPage from "@/app/(settings)/settings/rules/page";
import MailboxesPage from "@/app/(admin)/mailboxes/page";
import ImportPage from "@/app/(settings)/settings/import/page";
import ExportPage from "@/app/(settings)/settings/export/page";
import MailboxPage from "@/app/(admin)/mailboxes/[id]/page";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ComponentType } from "react";
import { Settings } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { headerButtonClass } from "@/components/page-header-utils";
import { Dialog, DialogContent, DialogTitle, ToolbarButton } from "@/design-system";
import { SettingsModalContext } from "./settings-modal-context";
import { getSettingsHref, parseSettingsParam, SETTINGS_PARAM, type SettingsSection } from "./settings-modal-utils";
import { SettingsNav } from "./settings-nav";

const PAGES: Record<SettingsSection, ComponentType> = {
	"account": AccountPage,
	"inbox": InboxPage,
	"security": SecurityPage,
	"api-keys": ApiKeysPage,
	"app-passwords": AppPasswordsPage,
	"mcp-credentials": McpCredentialsPage,
	"rules": RulesPage,
	"mailboxes": MailboxesPage,
	"import": ImportPage,
	"export": ExportPage,
};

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
									{mailboxId ? <MailboxPage /> : <Page />}
								</SettingsModalContext.Provider>
							</div>
						</div>
					</div>
				</DialogContent>
			</Dialog>
		</>
	);
}
