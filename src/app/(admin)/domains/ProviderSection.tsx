"use client";

import { useState } from "react";
import { AlertTriangle, Check, ChevronDown, Minus } from "@/components/icons";
import { useLanguage } from "@/components/language-provider";
import { Button, DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from "@/design-system";
import type { ProviderSectionProps } from "./types";
import { readSectionOpen, writeSectionOpen } from "./utils";

/** One mail direction: a status header with a service dropdown, then the selected service's setup. */
export default function ProviderSection<T extends string>({ title, hint, ok, value, options, disabled, onChange, cleanups, error, storageKey, children }: ProviderSectionProps<T>) {
	const { t } = useLanguage();
	const selected = options.find((option) => option.id === value);
	const selectedTitle = selected?.title ?? t("domains.notSelected");
	const choices = [...options, { id: "none" as const, title: t("domains.notSelected"), description: "" }];
	const [chosenOpen, setChosenOpen] = useState(() => readSectionOpen(storageKey));
	// Decided by the first known status and then kept, so finishing a setup does not close it mid-use.
	const [defaultOpen, setDefaultOpen] = useState<boolean | null>(null);
	if (defaultOpen === null && ok !== null) setDefaultOpen(!ok);
	const open = chosenOpen ?? defaultOpen ?? true;

	function toggle() {
		writeSectionOpen(storageKey, !open);
		setChosenOpen(!open);
	}

	// A newly picked service starts from its own default, so its setup is not hidden by an old choice.
	function pick(next: T | "none") {
		writeSectionOpen(storageKey, null);
		setChosenOpen(null);
		setDefaultOpen(null);
		onChange(next);
	}

	return (
		<section className="mt-3 rounded-xl bg-surface-subtle px-4 py-3 text-sm">
			<div className="flex items-center justify-between gap-3">
				<Button type="button" variant="ghost" aria-expanded={open} onClick={toggle} className="h-auto min-w-0 flex-1 justify-start gap-3 whitespace-normal p-0 text-left hover:bg-transparent">
					{ok === null ? (
						<span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface-strong"><Minus className="h-4 w-4 text-fg-muted" /></span>
					) : ok ? (
						<span title={t("domains.setUp")} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-green-600 text-white"><Check className="h-4 w-4" /></span>
					) : (
						<span title={t("domains.needsSetup")} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-100"><AlertTriangle className="h-4 w-4 text-amber-600" /></span>
					)}
					{/* Same label column and type as the status cards below. */}
					<span className="min-w-0 sm:w-56">
						<span className="block font-medium text-neutral-900">{title}</span>
						<span className="block text-xs font-normal text-neutral-500">{hint}</span>
					</span>
				</Button>
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<Button type="button" variant="ghost" className="h-auto shrink-0 gap-1 p-0 text-sm font-semibold text-fg hover:bg-transparent" disabled={disabled} aria-label={`${title}: ${selectedTitle}`}>
							{selectedTitle}
							<ChevronDown className="h-4 w-4" />
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent className="max-w-80">
						{choices.map((choice) => (
							<DropdownMenuCheckboxItem
								key={choice.id}
								checked={choice.id === (selected?.id ?? "none")}
								onCheckedChange={(checked) => { if (checked) pick(choice.id as T | "none"); }}
							>
								<span className="block font-medium text-fg">{choice.title}</span>
								{choice.description && <span className="block text-xs text-fg-muted">{choice.description}</span>}
							</DropdownMenuCheckboxItem>
						))}
					</DropdownMenuContent>
				</DropdownMenu>
			</div>
			{/* Hidden rather than unmounted: the setup inside reports the status shown above. */}
			{selected && <div hidden={!open} className="mt-3 border-t border-line pt-3">{children}</div>}
			{error && <p role="alert" className="mt-2 text-xs text-red-600">{error}</p>}
			{open && cleanups.map((cleanup) => (
				<div key={cleanup.title} className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs text-fg-muted">
					<span>{t("domains.stillSetUp", { title: cleanup.title })}</span>
					<Button size="sm" variant="outline" className="bg-white" disabled={cleanup.busy || cleanup.disabled} onClick={cleanup.onClick}>
						{cleanup.busy ? t("domains.removing") : t("domains.cleanUp")}
					</Button>
				</div>
			))}
		</section>
	);
}
