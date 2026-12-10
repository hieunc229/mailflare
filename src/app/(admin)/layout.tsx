"use client";

import { SkipToContent } from "@/components/skip-to-content";
import { Suspense, useState } from "react";
import { AppToaster } from "@/components/app-toaster";
import { useSettingsFilter } from "@/components/use-settings-filter";
import { HeaderSearch } from "@/components/header-search";
import { X } from "@/components/icons";
import { Button } from "@/design-system";
import { useAssistantPanel } from "@/components/agent/use-assistant-panel";
import { AssistantOpenContext } from "@/components/agent/assistant-open-state";
import { SettingsModal } from "@/components/settings/settings-modal";
import { useLanguage } from "@/components/language-provider";
import { AuthGuard } from "@/components/auth/auth-guard";
import { ComposeProvider } from "@/components/compose/compose-context";
import { FloatingComposer } from "@/components/compose/floating-composer";
import { MailSearchProvider } from "@/components/mail-search/mail-search-context";
import { MailboxProvider } from "@/components/mailbox-provider";
import { MailboxSelector } from "@/components/mailbox-selector";
import { LicenseIndicator } from "@/components/license-indicator";
import { AdminNav } from "@/components/admin-nav";
import { SidebarProvider } from "@/components/sidebar-state";
import clsx from "clsx";
import { usePathname } from "next/navigation";
import { adminPageTitles } from "@/components/admin-page-titles";
import { SidebarAside, MobileMenuButton } from "@/components/sidebar-aside";
import { SidebarResizeBoundary } from "@/components/sidebar-resize-boundary";
import { ShortcutsProvider } from "@/components/shortcuts";
import { RouteTitle } from "@/components/route-title";

const primaryOnlyPrefixes = [
  "/agent",
  "/api-keys",
  "/webhooks",
  "/plugins",
  "/system",
  "/video-calls",
  "/spam-filter",
  "/backups",
  "/branding",
  "/licenses",
  "/activity",
  "/audit-logs",
  "/general",
  "/ai-usage",
];

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { t } = useLanguage();
  const pathname = usePathname();
  const [query, setQuery] = useState("");
  const assistant = useAssistantPanel();
  const requirePrimary = primaryOnlyPrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  const mobileTitleKey = adminPageTitles[pathname];
  const mobileTitle = mobileTitleKey ? t(mobileTitleKey) : undefined;

  const [main, setMain] = useState<HTMLElement | null>(null);
  // Searching for the page's own name keeps the whole page.
  const searchedPageName = query.trim() !== "" && (mobileTitle?.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) ?? false);
  const noMatchingSettings = useSettingsFilter(main, query, searchedPageName);

  return (
    <AuthGuard requireMailbox requireRole="admin" requirePrimary={requirePrimary}>
      <SidebarProvider expandedWidth={256} mobileOverlay>
      <MailboxProvider>
        <ComposeProvider>
          <MailSearchProvider>
          <ShortcutsProvider>
            <RouteTitle />
          <div className="safe-area grid h-dvh grid-cols-[minmax(0,1fr)] md:grid-cols-[var(--sidebar-width)_minmax(0,1fr)] overflow-hidden bg-[#f6f8fc] transition-[grid-template-columns]" style={{ transitionDuration: "var(--sidebar-transition-duration)" }}>
            <SkipToContent />
            <SidebarAside>
              <div className="h-full">
                <AdminNav query={query} />
              </div>
              <SidebarResizeBoundary />
            </SidebarAside>
            <div className="flex min-h-0 min-w-0 flex-col">
              <header className="flex h-16 w-full shrink-0 items-center gap-3 pr-4 text-sm">
                <MobileMenuButton className="ml-2" />
                {mobileTitle && <p aria-hidden="true" className="min-w-0 truncate text-base font-medium text-fg md:hidden">{mobileTitle}</p>}
                <HeaderSearch
                  value={query}
                  onChange={setQuery}
                  label={t("admin.search")}
                  mobileEnd
                  trailing={query ? (
                    <Button type="button" variant="ghost" size="sm" onMouseDown={(event) => event.preventDefault()} onClick={() => setQuery("")} aria-label={t("search.clear")}>
                      <X className="h-4 w-4" />
                    </Button>
                  ) : null}
                />
                <LicenseIndicator />
                <div className="flex shrink-0 items-center gap-1">
                  <Suspense fallback={null}><SettingsModal /></Suspense>
                  {assistant.button}
                  <MailboxSelector />
                </div>
              </header>
              <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
                <AssistantOpenContext.Provider value={assistant.visible}>
                  <main ref={setMain} id="main-content" tabIndex={-1} className={clsx("focus:outline-none page-flush min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain rounded-tl-3xl max-md:rounded-t-3xl max-md:bg-white max-md:pb-24 px-6 py-6 scrollbar-gutter-stable lg:px-12", mobileTitle && "max-md:[&_h1]:sr-only")} aria-hidden={assistant.covering} inert={assistant.covering}>
                    <div className="w-full max-w-3xl">
                      {children}
                      {noMatchingSettings && <p role="status" className="py-6 text-sm text-fg-muted">{t("admin.searchNoMatch")}</p>}
                    </div>
                  </main>
                </AssistantOpenContext.Provider>
                {assistant.panel}
              </div>
            </div>
            <FloatingComposer />
            <AppToaster />
          </div>
          </ShortcutsProvider>
          </MailSearchProvider>
        </ComposeProvider>
      </MailboxProvider>
      </SidebarProvider>
    </AuthGuard>
  );
}
