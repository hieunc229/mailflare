import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { LoaderCircle } from "@/components/icons";
import { cn } from "@/lib/utils";
import type { AlertProps, ProgressBarProps, SlotDivProps, SpinnerProps } from "./types";

const alertTones = {
	danger: "border-danger-line bg-danger-tint text-danger-strong",
	warning: "border-warning-line bg-warning-tint text-warning",
	success: "border-success-line bg-success-tint text-success",
} as const;

const alertShapes = {
	inline: "rounded-lg",
	banner: "rounded-2xl font-medium",
} as const;

/**
 * Tinted status message. Pass `role="alert"` or `role="status"` when it appears after an action.
 *
 * @example
 * <Alert tone="danger" role="alert">{error}</Alert>
 */
export function Alert({ tone, shape = "inline", className, ...props }: AlertProps) {
	return <div className={cn(alertShapes[shape], "border px-4 py-3 text-sm", alertTones[tone], className)} {...props} />;
}

/**
 * Icon-and-text row on a subtle background. Use `asChild` to render a `label`.
 *
 * @example
 * <InfoRow asChild><label><Checkbox />Use all domains</label></InfoRow>
 */
export function InfoRow({ asChild = false, className, ...props }: SlotDivProps) {
	const Comp: React.ElementType = asChild ? Slot : "div";
	return <Comp className={cn("flex items-start gap-3 rounded-xl bg-surface-subtle p-4", className)} {...props} />;
}

/**
 * Centred "nothing here" message.
 *
 * @example
 * <EmptyState>No deliveries yet.</EmptyState>
 */
export function EmptyState({ asChild = false, className, ...props }: SlotDivProps) {
	const Comp: React.ElementType = asChild ? Slot : "div";
	return <Comp className={cn("px-4 py-8 text-center text-fg-muted", className)} {...props} />;
}

const spinnerSizes = { sm: "h-3.5 w-3.5", md: "h-4 w-4", lg: "h-6 w-6" } as const;

/**
 * Spinning loader icon. Decorative: put the status text next to it.
 *
 * @example
 * <Spinner />
 */
export function Spinner({ size = "md", className }: SpinnerProps) {
	return <LoaderCircle className={cn(spinnerSizes[size], "animate-spin", className)} />;
}

/**
 * Thin determinate progress bar with `progressbar` semantics.
 *
 * @example
 * <ProgressBar value={percent} aria-label="Import progress" />
 */
export function ProgressBar({ value, className, ...props }: ProgressBarProps) {
	return (
		<div
			role="progressbar"
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={value}
			className={cn("h-1.5 overflow-hidden rounded-full bg-surface-muted", className)}
			{...props}
		>
			<div className="h-full bg-primary transition-[width] motion-reduce:transition-none" style={{ width: `${value}%` }} />
		</div>
	);
}
