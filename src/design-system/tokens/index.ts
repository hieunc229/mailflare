/**
 * Token reference. Colours are defined in `theme.css`; the other scales are Tailwind's own, listed here with
 * the steps the app uses. Class names are written out in full so Tailwind generates them.
 */
export const colorTokens = {
	Surfaces: ["bg-canvas", "bg-canvas-hover", "bg-accent-surface", "bg-surface", "bg-surface-subtle", "bg-surface-muted", "bg-surface-strong"],
	Text: ["text-fg", "text-fg-body", "text-fg-secondary", "text-fg-muted", "text-fg-subtle", "text-on-fill"],
	Lines: ["border-line", "border-line-subtle", "border-line-strong"],
	Brand: ["bg-primary", "bg-primary-hover", "text-accent", "text-accent-strong", "bg-accent-tint", "bg-accent-selected", "outline-focus"],
	Status: [
		"text-danger", "text-danger-strong", "bg-danger-tint", "border-danger-line",
		"text-warning", "bg-warning-tint", "border-warning-line",
		"text-success", "text-success-accent", "bg-success-tint", "border-success-line",
	],
} as const;

export const spacingSteps = ["w-0", "w-0.5", "w-1", "w-1.5", "w-2", "w-2.5", "w-3", "w-4", "w-5", "w-6", "w-8", "w-10", "w-12"] as const;
export const radiusSteps = ["rounded-md", "rounded-lg", "rounded-xl", "rounded-2xl", "rounded-3xl", "rounded-full"] as const;
export const shadowSteps = ["shadow-sm", "shadow-lg", "shadow-xl", "shadow-2xl"] as const;
export const textSteps = ["text-xs", "text-sm", "text-base", "text-lg", "text-xl", "text-2xl", "text-3xl"] as const;
export const weightSteps = ["font-medium", "font-semibold"] as const;
export const durationSteps = ["duration-200", "duration-300"] as const;

/** Stacking layers in use. Kept as stock classes so `cn()` can still override them. */
export const zLayer = {
	menu: "z-50",
	menuRaised: "z-[130]",
	menuTop: "z-[200]",
	tooltip: "z-[100]",
	select: "z-[300]",
	confirm: "z-[400]",
} as const;

/** The app's emphasized easing curve. */
export const easeEmphasized = "ease-[cubic-bezier(0.2,0.8,0.2,1)]";
