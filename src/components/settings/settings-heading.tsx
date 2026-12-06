"use client";

import { SectionHeading } from "@/design-system";
import { cn } from "@/lib/utils";
import { useSettingsModal } from "./settings-modal-context";

/** Keeps a heading at the top of the settings modal, fading into its background. Undefined outside the modal. */
export function useSettingsHeaderClass() {
	return useSettingsModal() ? "sticky top-0 z-10 bg-linear-to-b from-canvas from-75% to-transparent py-4" : undefined;
}

export function SettingsHeading({ title, description, className }: { title: string; description?: string; className?: string }) {
	const headerClass = useSettingsHeaderClass();
	return <SectionHeading title={title} description={description} className={cn(headerClass, className)} />;
}
