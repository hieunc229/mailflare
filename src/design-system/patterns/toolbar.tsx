"use client";

import { forwardRef, Fragment, useLayoutEffect, useRef, useState } from "react";
import { MoreVerticalOutline } from "@/components/icons";
import { cn } from "@/lib/utils";
import { Button } from "../primitives/button";
import { Tooltip } from "../primitives/tooltip";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./dropdown-menu";
import { getVisibleActionCount } from "./toolbar-utils";
import type { ToolbarButtonProps, ToolbarOverflowProps, ToolbarProps } from "./types";

/**
 * Row of icon actions, such as the one above an email.
 *
 * @example
 * <Toolbar aria-label="Message actions"><ToolbarButton label="Archive" icon={<Archive className="h-4 w-4" />} onClick={archive} /></Toolbar>
 */
export function Toolbar({ className, ...props }: ToolbarProps) {
	return <div role="group" className={cn("flex min-w-0 items-center gap-2 text-fg-secondary", className)} {...props} />;
}

/**
 * Icon action with a tooltip and an accessible name. Works as a `DropdownMenuTrigger asChild` child.
 *
 * @example
 * <ToolbarButton label="Delete" destructive icon={<Trash2 className="h-4 w-4" />} onClick={remove} />
 */
export const ToolbarButton = forwardRef<HTMLButtonElement, ToolbarButtonProps>(
	({ label, hint, icon, destructive = false, count = 0, tooltipClassName, className, type = "button", ...props }, ref) => (
		<Tooltip label={hint ?? label} className={tooltipClassName}>
			<Button
				ref={ref}
				type={type}
				variant="round"
				size="round"
				aria-label={label}
				className={cn(destructive && "text-danger hover:text-danger-strong", className)}
				{...props}
			>
				<span className="relative inline-flex">
					{icon}
					{count > 0 && (
						<span aria-hidden="true" className="absolute -right-2 -top-2 min-w-4 rounded-full bg-primary px-1 text-center text-[10px] font-semibold leading-4 text-on-fill">
							{count}
						</span>
					)}
				</span>
			</Button>
		</Tooltip>
	),
);
ToolbarButton.displayName = "ToolbarButton";

/**
 * Divider between groups of toolbar actions.
 *
 * @example
 * <ToolbarDivider />
 */
export function ToolbarDivider({ className }: { className?: string }) {
	return <span aria-hidden="true" className={cn("mx-2 h-5 w-px shrink-0 bg-line", className)} />;
}

/**
 * Actions that fill the available width; the rest move into a "More" menu. Place inside a `Toolbar`.
 *
 * @example
 * <ToolbarOverflow actions={actions} moreLabel="More actions"><DropdownMenuItem onSelect={showSource}>Show original</DropdownMenuItem></ToolbarOverflow>
 */
export function ToolbarOverflow({ actions, moreLabel, children, disabled = false, className }: ToolbarOverflowProps) {
	const ref = useRef<HTMLDivElement>(null);
	const [visibleCount, setVisibleCount] = useState(0);
	const layoutKey = JSON.stringify(actions.map((action) => [action.id, action.group ?? ""]));

	useLayoutEffect(() => {
		const element = ref.current;
		if (!element) return;
		const row = element;
		const groups = (JSON.parse(layoutKey) as string[][]).map(([, group]) => group);
		function update() {
			setVisibleCount(getVisibleActionCount({ availableWidth: row.clientWidth, groups }));
		}
		update();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(update);
		observer.observe(row);
		return () => observer.disconnect();
	}, [layoutKey]);

	const overflow = actions.slice(visibleCount);

	return (
		<div ref={ref} className={cn("flex min-w-0 flex-1 items-center gap-3 overflow-hidden", className)}>
			{actions.slice(0, visibleCount).map(({ id, group, onSelect, disabled: actionDisabled, ...action }, index) => (
				<Fragment key={id}>
					{index > 0 && group !== actions[index - 1].group && <ToolbarDivider />}
					<ToolbarButton {...action} disabled={disabled || actionDisabled} onClick={onSelect} />
				</Fragment>
			))}
			{(overflow.length > 0 || children) && (
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<ToolbarButton label={moreLabel} icon={<MoreVerticalOutline size={14} weight="fill" />} disabled={disabled} />
					</DropdownMenuTrigger>
					<DropdownMenuContent variant="raised" className="text-fg">
						{overflow.map((action) => (
							<DropdownMenuItem
								key={action.id}
								icon={action.icon}
								destructive={action.destructive}
								disabled={action.disabled}
								onSelect={action.onSelect}
							>
								{action.label}
							</DropdownMenuItem>
						))}
						{overflow.length > 0 && children && <DropdownMenuSeparator />}
						{children}
					</DropdownMenuContent>
				</DropdownMenu>
			)}
		</div>
	);
}
