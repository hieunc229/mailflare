import { AlertTriangle } from "@/components/icons";
import { Input, Tooltip } from "@/design-system";
import { cn } from "@/lib/utils";
import type { UnitInputProps } from "./types";

/**
 * Number box with its unit (MB, days) laid over the right edge, and an optional warning icon next to the unit.
 * The browser's own up/down arrows are hidden so the unit has the space.
 */
export function UnitInput({ unit, warning, className, ...props }: UnitInputProps) {
	return (
		<div className="relative">
			<Input
				type="number"
				className={cn(
					"[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
					warning ? "pr-20" : "pr-14",
					className,
				)}
				{...props}
			/>
			{warning && (
				<Tooltip label={warning} className="absolute right-12 top-1/2 -translate-y-1/2">
					<AlertTriangle aria-label={warning} className="h-4 w-4 text-warning" />
				</Tooltip>
			)}
			<span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-fg-muted">{unit}</span>
		</div>
	);
}
