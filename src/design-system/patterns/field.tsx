import { cn } from "@/lib/utils";
import { Label } from "../primitives/label";
import type { FieldProps, SettingRowProps } from "./types";

/**
 * Label, control and optional hint, stacked.
 *
 * @example
 * <Field label="Title" htmlFor="template-title"><Input id="template-title" /></Field>
 */
export function Field({ label, htmlFor, hint, spacing = "sm", children, className }: FieldProps) {
	return (
		<div className={cn(spacing === "sm" ? "space-y-1.5" : "space-y-2", className)}>
			<Label htmlFor={htmlFor}>{label}</Label>
			{children}
			{hint && <p className="text-sm text-fg-muted">{hint}</p>}
		</div>
	);
}

/**
 * One setting as two columns: label and description on the left, the control on the right, both top-aligned.
 * Stacks on small screens. Rows in a column are separated by a divider.
 *
 * @example
 * <SettingRow label="Link lifetime" htmlFor="days" description="Days a link works."><Input id="days" /></SettingRow>
 */
export function SettingRow({ label, htmlFor, description, children, className }: SettingRowProps) {
	return (
		<div data-setting-block="" className={cn("grid items-start gap-x-8 gap-y-2 py-4 first:pt-0 last:pb-0 md:grid-cols-2", className)}>
			<div className="space-y-1">
				<Label htmlFor={htmlFor}>{label}</Label>
				{description && <p className="text-sm text-fg-muted">{description}</p>}
			</div>
			<div className="flex md:justify-end [&>:not([role=switch])]:w-full [&>:not([role=switch])]:max-w-64">{children}</div>
		</div>
	);
}
