"use client";

import { SectionHeading } from "@/design-system";
import { cn } from "@/lib/utils";
import { useSettingsModal } from "./settings-modal-context";

/** Keeps a heading at the top of the settings modal, fading into its background; on phones it scrolls with the page. Undefined outside the modal. */
export function useSettingsHeaderClass() {
	return useSettingsModal() ? "settings-heading z-10 md:sticky md:top-0 bg-linear-to-b from-surface from-75% to-transparent py-4 md:pr-14" : undefined;
}

export function SettingsHeading({ title, description, info, className }: { title: string; description?: string; info?: string; className?: string }) {
	const headerClass = useSettingsHeaderClass();
	return <SectionHeading title={title} description={description} info={info} className={cn(headerClass, className)} />;
}
