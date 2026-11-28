import * as React from "react";
import { cn } from "@/lib/utils";
import type { IconButtonProps } from "./types";

/**
 * Round icon-only button. An accessible name is required.
 *
 * @example
 * <IconButton aria-label="Close" onClick={onClose}><X className="h-4 w-4" /></IconButton>
 */
export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
	({ className, type = "button", ...props }, ref) => (
		<button ref={ref} type={type} className={cn("rounded-full p-2 text-fg-secondary hover:bg-surface-muted", className)} {...props} />
	),
);
IconButton.displayName = "IconButton";
