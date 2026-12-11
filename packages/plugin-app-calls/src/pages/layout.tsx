"use client";

import { Suspense, type ReactNode } from "react";
import { AuthGuard } from "@mailflare/plugin-sdk/host/components/auth/auth-guard";
import { MailboxProvider } from "@mailflare/plugin-sdk/host/components/mailbox-provider";
import { MailboxSelector } from "@mailflare/plugin-sdk/host/components/mailbox-selector";
import { SettingsModal } from "@mailflare/plugin-sdk/host/components/settings/settings-modal";
import { SkipToContent } from "@mailflare/plugin-sdk/host/components/skip-to-content";
import { AppPageGate } from "@mailflare/plugin-sdk/host/plugins/app-page-gate";

/** The frame of the Calls page: a header with the apps menu and account menu, and the page below it. */
export default function VideoCallsLayout({ children }: { children: ReactNode }) {
	return (
		<AuthGuard>
			<MailboxProvider>
				<div className="safe-area flex h-dvh flex-col overflow-hidden bg-[#f6f8fc]">
					<SkipToContent />
					<header className="flex h-16 w-full shrink-0 items-center justify-end gap-1 px-4 text-sm">
						<Suspense fallback={null}><SettingsModal /></Suspense>
						<MailboxSelector />
					</header>
					<main id="main-content" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto px-4 pb-8 focus:outline-none">
						<AppPageGate app="app-calls">{children}</AppPageGate>
					</main>
				</div>
			</MailboxProvider>
		</AuthGuard>
	);
}
