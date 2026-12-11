"use client";

import { useEffect, useState } from "react";
import type { MenuApp } from "@/lib/apps/availability-utils";

const CACHE_MS = 30_000;
let cached: { at: number; apps: Promise<MenuApp[]> } | null = null;

function loadApps(): Promise<MenuApp[]> {
	if (cached && Date.now() - cached.at < CACHE_MS) return cached.apps;
	const apps = fetch("/api/apps").then(async (response) => {
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		return ((await response.json()) as { apps: MenuApp[] }).apps;
	});
	const entry = { at: Date.now(), apps };
	cached = entry;
	apps.catch(() => {
		if (cached === entry) cached = null;
	});
	return apps;
}

/** Forget the answer, for example after the account changes. */
export function resetVisibleApps(): void {
	cached = null;
}

/**
 * The apps this account can open, or null until known (and when the answer cannot be read), so a screen shows
 * what it showed before rather than hiding things on a failed request.
 */
export function useVisibleApps(accountKey?: string | null): MenuApp[] | null {
	const [apps, setApps] = useState<MenuApp[] | null>(null);
	useEffect(() => {
		let active = true;
		// A different account may see different apps.
		resetVisibleApps();
		loadApps()
			.then((list) => {
				if (active) setApps(list);
			})
			.catch(() => undefined);
		return () => {
			active = false;
		};
	}, [accountKey]);
	return apps;
}
