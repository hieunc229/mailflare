"use client";

import { createContext, useContext } from "react";

/** Set while a page renders inside the settings modal, where the route pathname and params do not apply. */
export const SettingsModalContext = createContext<{ mailboxesBase: string; mailboxId?: string; sub?: string } | null>(null);

export function useSettingsModal() {
	return useContext(SettingsModalContext);
}
