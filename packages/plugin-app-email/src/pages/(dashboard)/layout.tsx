"use client";

import { SkipToContent } from "@mailflare/plugin-sdk/host/components/skip-to-content";
import { Suspense, useEffect } from "react";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import { AuthGuard } from "@mailflare/plugin-sdk/host/components/auth/auth-guard";
import { ComposeProvider } from "@mailflare/plugin-sdk/host/components/compose/compose-context";
import { FloatingComposer } from "@mailflare/plugin-sdk/host/components/compose/floating-composer";
import { MailSearchInput } from "@mailflare/plugin-sdk/host/components/mail-search/mail-search-input";
import { MailSearchProvider } from "@mailflare/plugin-sdk/host/components/mail-search/mail-search-context";
import { MailboxProvider } from "@mailflare/plugin-sdk/host/components/mailbox-provider";
import { MailboxSelector } from "@mailflare/plugin-sdk/host/components/mailbox-selector";
import { AgentPanel } from "@mailflare/plugin-sdk/host/components/agent/agent-panel";
import { AssistantButton } from "@mailflare/plugin-sdk/host/components/agent/use-assistant-panel";
import { AssistantOpenContext } from "@mailflare/plugin-sdk/host/components/agent/assistant-open-state";
import { DnsSkippedBanner } from "@mailflare/plugin-sdk/host/components/dns-skipped-banner";
import { LicenseIndicator } from "@mailflare/plugin-sdk/host/components/license-indicator";
import { DashboardNav } from "@mailflare/plugin-sdk/host/components/dashboard-nav";
import { SidebarProvider } from "@mailflare/plugin-sdk/host/components/sidebar-state";
import { SidebarAside, MobileMenuButton } from "@mailflare/plugin-sdk/host/components/sidebar-aside";
import { SidebarResizeBoundary } from "@mailflare/plugin-sdk/host/components/sidebar-resize-boundary";
import { ShortcutsProvider } from "@mailflare/plugin-sdk/host/components/shortcuts";
import clsx from "clsx";
import { usePathname } from "next/navigation";
import { useDashboardState } from "@mailflare/plugin-sdk/host/app/(dashboard)/dashboard-state";
import { useAssistantAvailability } from "@mailflare/plugin-sdk/host/app/(dashboard)/use-assistant-availability";
import { RouteTitle } from "@mailflare/plugin-sdk/host/components/route-title";
import { useAppBadge } from "@mailflare/plugin-sdk/host/hooks/use-app-badge";
import { UndoToasts } from "@mailflare/plugin-sdk/host/components/messages/undo-toasts";
import { AppToaster } from "@mailflare/plugin-sdk/host/components/app-toaster";
import { PromotionToast } from "@mailflare/plugin-sdk/host/components/messages/promotion-toast";
import { SettingsModal } from "@mailflare/plugin-sdk/host/components/settings/settings-modal";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { t } = useLanguage();
  const pathname = usePathname();
  // Contacts is a list page like Mailboxes: gray page, white rows, no white panel.
  const listPage = pathname === "/contacts" || pathname.startsWith("/contacts/");
  const { assistantOpen, setAssistantOpen, assistantFullSize, setAssistantFullSize } = useDashboardState();
  const assistantEnabled = useAssistantAvailability();
  const assistantVisible = assistantEnabled === true && assistantOpen;
  useAppBadge();

  useEffect(() => {
    if (assistantEnabled === false && (assistantOpen || assistantFullSize)) {
      setAssistantOpen(false);
      setAssistantFullSize(false);
    }
  }, [assistantEnabled, assistantOpen, assistantFullSize, setAssistantOpen, setAssistantFullSize]);

  return (
    <AuthGuard>
      <SidebarProvider mobileOverlay>
        <MailboxProvider>
          <ComposeProvider>
            <MailSearchProvider>
              <ShortcutsProvider>
                <RouteTitle />
                <div className="safe-area grid h-dvh grid-cols-[minmax(0,1fr)] overflow-hidden bg-[#f6f8fc] transition-[grid-template-columns] md:grid-cols-[var(--sidebar-width)_minmax(0,1fr)]" style={{ transitionDuration: "var(--sidebar-transition-duration)" }}>
                  <SkipToContent />
                  <SidebarAside>
                    <div className="h-full">
                      <DashboardNav />
                    </div>
                    <SidebarResizeBoundary />
                  </SidebarAside>
                  <div className="flex min-h-0 min-w-0 flex-col">
                    <header className="flex h-16 w-full shrink-0 items-center gap-3 pr-4 text-sm">
                      <MobileMenuButton className="ml-2" />
                      <MailSearchInput mobileEnd />
                      {/* <Link
                        href="/settings/account"
                        className="flex h-10 w-10 items-center justify-center rounded-full text-neutral-600 hover:bg-neutral-200"
                        title="Account Settings"
                      >
                        <HelpCircle className="h-5 w-5" />
                      </Link> */}
                      <LicenseIndicator />
                      <div className="flex shrink-0 items-center gap-1">
                        <Suspense fallback={null}><SettingsModal /></Suspense>
                        {assistantEnabled && <AssistantButton open={assistantOpen} onToggle={() => { setAssistantOpen((current) => !current); setAssistantFullSize(false); }} />}
                        <MailboxSelector />
                      </div>
                    </header>
                    <DnsSkippedBanner />
                    <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
                      <AssistantOpenContext.Provider value={assistantVisible}>
                        <main id="main-content" tabIndex={-1} className={clsx("focus:outline-none page-flush min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain scrollbar-gutter-stable", listPage ? "rounded-tl-3xl max-md:rounded-t-3xl max-md:bg-white max-md:pb-24" : "rounded-t-3xl bg-white")} aria-hidden={assistantVisible && assistantFullSize} inert={assistantVisible && assistantFullSize}>
                          {children}
                        </main>
                      </AssistantOpenContext.Provider>
                      <aside className={clsx(assistantFullSize ? "pl-0" : "pl-4", `min-h-0 min-w-0 shrink-0 overflow-hidden transition-[width] duration-300 ease-in-out motion-reduce:transition-none pr-2 pb-2 max-md:p-0`, assistantVisible ? "" : "opacity-0")} style={{ width: assistantVisible ? assistantFullSize ? "100%" : "min(390px, 100%)" : "0px" }} aria-hidden={!assistantVisible} inert={!assistantVisible}>
                        {assistantEnabled && <AgentPanel open={assistantVisible} fullSize={assistantFullSize} onToggleFullSize={() => setAssistantFullSize((current) => !current)} onClose={() => { setAssistantOpen(false); setAssistantFullSize(false); }} />}
                      </aside>
                    </div>
                  </div>
                  <FloatingComposer showButton={!assistantVisible} />
                  <UndoToasts />
                  <AppToaster />
                  <PromotionToast />
                </div>
              </ShortcutsProvider>
            </MailSearchProvider>
          </ComposeProvider>
        </MailboxProvider>
      </SidebarProvider>
    </AuthGuard>
  );
}
