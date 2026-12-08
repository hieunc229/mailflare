"use client";

import { useId } from "react";
import { Check, ChevronDown } from "@/components/icons";
import { cn } from "@/lib/utils";
import { Button } from "../primitives/button";
import { Radio } from "../primitives/radio";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./dropdown-menu";
import type { ChoicePickerProps, PreviewProps } from "./types";

const TONES = {
	auto: { frame: "bg-surface-muted", page: "bg-surface", side: "bg-surface-subtle", line: "bg-surface-strong", accent: "bg-primary" },
	light: { frame: "bg-preview-light-frame", page: "bg-preview-light", side: "bg-preview-light-side", line: "bg-preview-light-line", accent: "bg-preview-accent" },
	dark: { frame: "bg-preview-dark-frame", page: "bg-preview-dark", side: "bg-preview-dark-side", line: "bg-preview-dark-line", accent: "bg-preview-accent" },
};

function Window({ tone, layout }: { tone: keyof typeof TONES; layout: NonNullable<PreviewProps["layout"]> }) {
	const color = TONES[tone];
	const line = cn("h-0.5 rounded-full", color.line);
	const accent = cn("h-0.5 rounded-full", color.accent);
	return (
		<span className={cn("flex h-full w-full p-2", color.frame)}>
			<span className={cn("flex flex-1 overflow-hidden rounded-sm shadow-sm", color.page)}>
				<span className={cn("w-3 shrink-0", color.side)} />
				{layout === "message" && (
					<span className="flex flex-1 flex-col gap-1 p-1.5">
						<span className={cn(accent, "w-1/2 self-end")} />
						<span className={cn(line, "w-2/3")} />
						<span className={cn(line, "w-1/3")} />
						<span className={cn(line, "w-3/4")} />
						<span className={cn(accent, "w-2/3 self-end")} />
						<span className={cn(accent, "w-1/3 self-end")} />
					</span>
				)}
				{layout === "columns" && (
					<>
						<span className="flex w-2/5 flex-col gap-1.5 p-1.5">
							<span className={accent} />
							<span className={line} />
							<span className={line} />
							<span className={line} />
							<span className={line} />
						</span>
						<span className={cn("flex flex-1 flex-col gap-1 border-l p-1.5", tone === "auto" && "border-line")}>
							<span className={cn(line, "w-1/2")} />
							<span className={line} />
							<span className={line} />
							<span className={cn(line, "w-2/3")} />
						</span>
					</>
				)}
				{layout === "rows" && (
					<span className="flex flex-1 flex-col gap-1.5 p-1.5">
						<span className={accent} />
						<span className={line} />
						<span className={line} />
						<span className={line} />
						<span className={line} />
					</span>
				)}
			</span>
		</span>
	);
}

/**
 * Small drawing of the app window, for a `ChoicePicker` option.
 *
 * @example
 * <Preview tone="system" />
 */
export function Preview({ tone = "auto", layout = "message" }: PreviewProps) {
	if (tone !== "system") return <Window tone={tone} layout={layout} />;
	return (
		<span className="relative block h-full w-full">
			<Window tone="light" layout={layout} />
			<span className="absolute inset-0 [clip-path:inset(0_0_0_50%)]">
				<Window tone="dark" layout={layout} />
			</span>
		</span>
	);
}

/**
 * Pick one of a few options by its picture. Native radios, so arrow keys work. Phones get a dropdown of previews and labels instead.
 *
 * @example
 * <ChoicePicker label="Theme" value={theme} onChange={setTheme} options={[{ value: "light", label: "Light", preview: <Preview tone="light" /> }]} />
 */
export function ChoicePicker<Value extends string>({ label, value, options, onChange }: ChoicePickerProps<Value>) {
	const name = useId();
	const selected = options.find((option) => option.value === value);
	return (
		<>
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button type="button" variant="ghost" data-choice-trigger="" aria-label={`${label}: ${selected?.label ?? ""}`} className="h-auto gap-2 p-0 md:hidden">
					<ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-fg-muted" />
					<span aria-hidden="true" className="block h-16 w-24 overflow-hidden rounded-lg">{selected?.preview}</span>
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent variant="raised">
				{options.map((option) => (
					<DropdownMenuItem key={option.value} onSelect={() => onChange(option.value)} aria-current={option.value === value} className="gap-3">
						<span aria-hidden="true" className="block h-12 w-18 shrink-0 overflow-hidden rounded-lg">{option.preview}</span>
						<span className="flex-1">{option.label}</span>
						{option.value === value && <Check aria-hidden="true" className="h-4 w-4 shrink-0 text-accent-strong" />}
					</DropdownMenuItem>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
		<div role="radiogroup" aria-label={label} className="flex justify-end gap-3 max-md:hidden">
			{options.map((option) => (
				<label
					key={option.value}
					title={option.label}
					className={cn(
						"block h-16 w-24 cursor-pointer overflow-hidden rounded-lg border-2 has-focus-visible:ring-2 has-focus-visible:ring-focus has-focus-visible:ring-offset-2",
						value === option.value ? "border-accent" : "border-transparent",
					)}
				>
					<Radio name={name} value={option.value} aria-label={option.label} checked={value === option.value} onChange={() => onChange(option.value)} className="sr-only" />
					<span aria-hidden="true" className="block h-full w-full">{option.preview}</span>
				</label>
			))}
		</div>
		</>
	);
}
