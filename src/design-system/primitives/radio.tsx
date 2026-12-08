import * as React from "react";
import { cn } from "@/lib/utils";
import type { RadioProps } from "./radio-types";

/**
 * Native radio button with the app styling. Give the options of one choice the same `name`.
 *
 * @example
 * <Radio name="ends" checked={ends === "never"} onChange={() => setEnds("never")} />
 */
export const Radio = React.forwardRef<HTMLInputElement, RadioProps>(
	({ className, ...props }, ref) => (
		<input
			type="radio"
			className={cn(
				"h-4 w-4 shrink-0 border-neutral-300 text-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
				className,
			)}
			ref={ref}
			{...props}
		/>
	),
);
Radio.displayName = "Radio";
