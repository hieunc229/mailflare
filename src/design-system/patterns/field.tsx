import { cn } from "@/lib/utils";
import { Label } from "../primitives/label";
import type { FieldProps } from "./types";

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
