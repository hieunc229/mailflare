"use client";

import type { ComponentType, ReactNode } from "react";
import { resolveAlias } from "@/lib/plugins/alias";
import { AppUnavailable } from "./app-page-gate";
import { appPages } from "./generated-app-pages";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Screen = ComponentType<any>;

/** The screen an app's package provides for a page file in src/app, or the "not available" notice when the build has no such app. */
export function AppPage({ app, page, ...props }: { app: string; page: string } & Record<string, unknown>) {
	const Component = (appPages[resolveAlias(app)] as Record<string, Screen> | undefined)?.[page];
	if (!Component) return <AppUnavailable />;
	return <Component {...props} />;
}

/** Whether the build has this screen of this app, so a link to it is only offered when it leads somewhere. */
export function hasAppScreen(app: string, page: string): boolean {
	return !!(appPages[resolveAlias(app)] as Record<string, Screen> | undefined)?.[page];
}

/** The frame an app's package provides around its screens; a build without the app shows the screens bare. */
export function AppLayout({ app, layout, children }: { app: string; layout: string; children: ReactNode }) {
	const Component = (appPages[resolveAlias(app)] as Record<string, Screen> | undefined)?.[layout];
	if (!Component) return <>{children}</>;
	return <Component>{children}</Component>;
}

/** A piece of another app's screen, shown only when that app is in the build (nothing otherwise). Booking shows Calendar's upcoming list this way. */
export function AppSlot({ app, name, ...props }: { app: string; name: string } & Record<string, unknown>) {
	const Component = (appPages[resolveAlias(app)] as Record<string, Screen> | undefined)?.[name];
	return Component ? <Component {...props} /> : null;
}
