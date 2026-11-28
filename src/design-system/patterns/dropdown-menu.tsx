"use client";

import * as Menu from "@radix-ui/react-dropdown-menu";
import { cn } from "@/lib/utils";
import { zLayer } from "../tokens";
import type { DropdownMenuContentProps, DropdownMenuItemProps } from "./types";

const contentVariants = {
	default: cn(zLayer.menu, "min-w-56 rounded-lg border border-line bg-surface p-1 text-sm shadow-lg"),
	raised: cn(zLayer.menuTop, "min-w-52 rounded-xl border border-line bg-surface p-1.5 shadow-xl"),
} as const;

/**
 * Menu root (Radix).
 *
 * @example
 * <DropdownMenu><DropdownMenuTrigger asChild><Button>More</Button></DropdownMenuTrigger><DropdownMenuContent>…</DropdownMenuContent></DropdownMenu>
 */
export const DropdownMenu = Menu.Root;

/**
 * Element that opens the menu.
 *
 * @example
 * <DropdownMenuTrigger asChild><IconButton aria-label="More">…</IconButton></DropdownMenuTrigger>
 */
export const DropdownMenuTrigger = Menu.Trigger;

/**
 * Portaled menu panel. `raised` sits above dialogs and sheets.
 *
 * @example
 * <DropdownMenuContent variant="raised" align="start">…</DropdownMenuContent>
 */
export function DropdownMenuContent({ variant = "default", align = "end", sideOffset = 6, className, ...props }: DropdownMenuContentProps) {
	return (
		<Menu.Portal>
			<Menu.Content align={align} sideOffset={sideOffset} className={cn(contentVariants[variant], className)} {...props} />
		</Menu.Portal>
	);
}

/**
 * One menu action.
 *
 * @example
 * <DropdownMenuItem destructive onSelect={onDelete}>Delete</DropdownMenuItem>
 */
export function DropdownMenuItem({ destructive = false, className, ...props }: DropdownMenuItemProps) {
	return (
		<Menu.Item
			className={cn(
				"flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-fg-body outline-none data-[disabled]:cursor-not-allowed data-[disabled]:text-fg-subtle data-[highlighted]:bg-surface-muted",
				destructive && "text-danger data-[highlighted]:bg-danger-tint",
				className,
			)}
			{...props}
		/>
	);
}
