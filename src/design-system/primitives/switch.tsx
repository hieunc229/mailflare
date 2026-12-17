"use client";

import { cn } from "@/lib/utils";
import type { SwitchProps } from "./switch-types";

/**
 * On/off toggle with `role="switch"`.
 *
 * @example
 * <Switch checked={enabled} onCheckedChange={setEnabled} aria-label="Enabled" />
 */
export function Switch({
	checked,
	onCheckedChange,
	className,
	disabled,
	size = "md",
	...props
}: SwitchProps) {
	return (
		<button
			type="button"
			role="switch"
			aria-checked={checked}
			disabled={disabled}
			onClick={() => onCheckedChange(!checked)}
			className={cn(
				"relative inline-flex shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
				size === "sm" ? "h-4 w-7" : "h-6 w-11",
				checked ? "bg-blue-600" : "bg-neutral-300",
				className,
			)}
			{...props}
		>
			<span
				className={cn(
					"pointer-events-none block rounded-full bg-white shadow-sm transition-transform",
					size === "sm" ? "h-3 w-3" : "h-5 w-5",
					checked ? (size === "sm" ? "translate-x-[14px]" : "translate-x-[21px]") : "translate-x-0.5",
				)}
			/>
		</button>
	);
}
