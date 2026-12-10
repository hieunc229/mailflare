"use client";

import * as Menu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronRight } from "@/components/icons";
import { cn } from "@/lib/utils";
import { zLayer } from "../tokens";
import type {
	DropdownMenuCheckboxItemProps,
	DropdownMenuContentProps,
	DropdownMenuItemProps,
	DropdownMenuLabelProps,
	DropdownMenuSeparatorProps,
	DropdownMenuSubContentProps,
	DropdownMenuSubTriggerProps,
} from "./types";

const contentVariants = {
	default: cn(zLayer.menu, "min-w-56 rounded-lg border border-line bg-surface p-1 text-sm text-fg-body shadow-lg"),
	raised: cn(zLayer.menuTop, "min-w-52 rounded-xl border border-line bg-surface p-1.5 text-fg-body shadow-xl"),
} as const;

// Long menus scroll inside the viewport instead of running off screen.
const scrollClass = "max-h-[min(24rem,var(--radix-dropdown-menu-content-available-height))] overflow-y-auto";

const itemClass =
	"flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-sm outline-none data-[disabled]:cursor-not-allowed data-[disabled]:text-fg-subtle data-[highlighted]:bg-surface-muted";

function ItemIcon({ children }: { children: React.ReactNode }) {
	return <span className="flex h-4 w-4 shrink-0 items-center justify-center" aria-hidden="true">{children}</span>;
}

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
			<Menu.Content
				align={align}
				sideOffset={sideOffset}
				collisionPadding={8}
				className={cn(contentVariants[variant], scrollClass, className)}
				{...props}
			/>
		</Menu.Portal>
	);
}

/**
 * One menu action. `icon` sits in a fixed slot before the label.
 *
 * @example
 * <DropdownMenuItem icon={<Trash2 className="h-4 w-4" />} destructive onSelect={onDelete}>Delete</DropdownMenuItem>
 */
export function DropdownMenuItem({ destructive = false, icon, className, children, ...props }: DropdownMenuItemProps) {
	return (
		<Menu.Item className={cn(itemClass, destructive && "text-danger data-[highlighted]:bg-danger-tint", className)} {...props}>
			{icon ? (
				<>
					<ItemIcon>{icon}</ItemIcon>
					<span className="min-w-0 flex-1">{children}</span>
				</>
			) : children}
		</Menu.Item>
	);
}

/**
 * Menu action that toggles, with a check mark when on.
 *
 * @example
 * <DropdownMenuCheckboxItem checked={on} onCheckedChange={setOn}>Show images</DropdownMenuCheckboxItem>
 */
export function DropdownMenuCheckboxItem({ className, children, ...props }: DropdownMenuCheckboxItemProps) {
	return (
		<Menu.CheckboxItem className={cn(itemClass, className)} {...props}>
			<ItemIcon>
				<Menu.ItemIndicator><Check className="h-4 w-4" /></Menu.ItemIndicator>
			</ItemIcon>
			<span className="min-w-0 flex-1">{children}</span>
		</Menu.CheckboxItem>
	);
}

/**
 * Heading for a group of items.
 *
 * @example
 * <DropdownMenuLabel>Move to</DropdownMenuLabel>
 */
export function DropdownMenuLabel({ className, ...props }: DropdownMenuLabelProps) {
	return <Menu.Label className={cn("px-3 pb-1 pt-2 text-sm font-medium text-fg-muted", className)} {...props} />;
}

/**
 * Rule between groups of items.
 *
 * @example
 * <DropdownMenuSeparator />
 */
export function DropdownMenuSeparator({ className, ...props }: DropdownMenuSeparatorProps) {
	return <Menu.Separator className={cn("my-1 h-px bg-line-subtle", className)} {...props} />;
}

/**
 * Submenu root.
 *
 * @example
 * <DropdownMenuSub><DropdownMenuSubTrigger>Templates</DropdownMenuSubTrigger><DropdownMenuSubContent>…</DropdownMenuSubContent></DropdownMenuSub>
 */
export const DropdownMenuSub = Menu.Sub;

/**
 * Item that opens a submenu.
 *
 * @example
 * <DropdownMenuSubTrigger icon={<Folder className="h-4 w-4" />}>Folders</DropdownMenuSubTrigger>
 */
export function DropdownMenuSubTrigger({ icon, className, children, ...props }: DropdownMenuSubTriggerProps) {
	return (
		<Menu.SubTrigger className={cn(itemClass, "data-[state=open]:bg-surface-muted", className)} {...props}>
			{icon && <ItemIcon>{icon}</ItemIcon>}
			<span className="min-w-0 flex-1">{children}</span>
			<ChevronRight className="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
		</Menu.SubTrigger>
	);
}

/**
 * Portaled submenu panel. Use the same `variant` as the parent content.
 *
 * @example
 * <DropdownMenuSubContent variant="raised">…</DropdownMenuSubContent>
 */
export function DropdownMenuSubContent({ variant = "default", sideOffset = 6, className, ...props }: DropdownMenuSubContentProps) {
	return (
		<Menu.Portal>
			<Menu.SubContent
				sideOffset={sideOffset}
				collisionPadding={8}
				className={cn(contentVariants[variant], scrollClass, className)}
				{...props}
			/>
		</Menu.Portal>
	);
}
