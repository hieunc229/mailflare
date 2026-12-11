"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useLanguage } from "@/components/language-provider";
import { useVisibleApps } from "./use-visible-apps";

/**
 * Shows an app's screens only while this account can open that app. Until the installation answers, or when it
 * cannot be asked, the screens show as they always did; the app's routes refuse requests on their own.
 */
export function AppPageGate({ app, account, children }: { app: string; account?: string | null; children: ReactNode }) {
	const visible = useVisibleApps(account);
	if (!visible || visible.some((entry) => entry.id === app)) return <>{children}</>;
	return <AppUnavailable />;
}

/** The notice shown in place of an app's screen the account cannot open, or that this build does not contain. */
export function AppUnavailable() {
	const { t } = useLanguage();
	return (
		<div className="flex h-full min-h-0 flex-col items-center justify-center gap-2 p-8 text-center">
			<h1 className="text-lg font-semibold text-fg">{t("apps.unavailable")}</h1>
			<p className="max-w-md text-sm text-fg-muted">{t("apps.unavailableHint")}</p>
			<Link href="/inbox" className="text-sm font-medium text-fg underline">{t("apps.backToInbox")}</Link>
		</div>
	);
}
