"use client";

import { notFound, usePathname } from "next/navigation";
import { useEffect, type ComponentType } from "react";
import { AuthGuard } from "@/components/auth/auth-guard";
import { useBranding } from "@/components/branding-provider";
import { useLanguage } from "@/components/language-provider";
import type { TranslationKey } from "@/lib/i18n/types";
import { AppPageGate } from "./app-page-gate";
import { matchAppPage } from "./app-match-utils";
import { appPages } from "./generated-app-pages";
import { builtApps } from "./generated-apps";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Screen = ComponentType<any>;

const screensOf = Object.fromEntries(Object.entries(appPages).map(([id, screens]) => [id, Object.keys(screens)]));

/**
 * Opens the screen of whichever app owns the address. The screen is found by the address itself: the key of an
 * app's `pages` export is the address without its leading slash (`notes`, `notes/[id]`), and the values of
 * `[id]` come in as the `params` prop. The app's own `layout` goes around it; without one the screen is shown
 * for signed-in accounts only. An address nothing answers is a plain "not found".
 */
export function AppCatchAll() {
	const pathname = usePathname();
	const { t } = useLanguage();
	const { appName } = useBranding();
	const match = matchAppPage(builtApps.map(({ id, paths }) => ({ id, paths })), screensOf, pathname);
	const entry = match && builtApps.find((app) => app.id === match.app);
	const title = entry ? `${entry.labelKey ? t(entry.labelKey as TranslationKey) : entry.name} - ${appName}` : null;
	useEffect(() => {
		if (title) document.title = title;
	}, [title]);

	if (!match || !entry) return notFound();
	const screens = appPages[match.app] as Record<string, Screen>;
	const Content = screens[match.key];
	const Layout = screens.layout;
	const screen = <AppPageGate app={match.app}><Content params={match.params} /></AppPageGate>;
	if (Layout) return <Layout>{screen}</Layout>;
	return <AuthGuard><main id="main-content" tabIndex={-1} className="h-dvh overflow-y-auto focus:outline-none">{screen}</main></AuthGuard>;
}
