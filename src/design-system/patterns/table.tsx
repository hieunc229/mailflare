import { cn } from "@/lib/utils";
import { Tooltip } from "../primitives/tooltip";
import { IconButton } from "./icon-button";
import type { TableActionProps, TableProps } from "./types";

/**
 * Table for a list of records, shaped like `List`: a header bar with rounded top corners, then one white row per record with a small gap between rows (rounded bottom corners on the last).
 * Put it on the page background, not on a white panel. Scrolls sideways when the columns do not fit. Write `thead`, `tbody`, `tr`, `th` and `td` inside.
 *
 * @example
 * <Table><thead><tr><th>Name</th></tr></thead><tbody><tr><td>Laptop</td></tr></tbody></Table>
 */
export function Table({ className, stickyHeader, ...props }: TableProps) {
	return (
		<div className={stickyHeader ? undefined : "overflow-x-auto"}>
			<table
				className={cn(
					"w-full border-separate border-spacing-y-1 text-left text-sm [&_th]:bg-surface [&_th]:px-5 [&_th]:py-3 [&_th]:text-xs [&_th]:font-medium [&_th]:uppercase [&_th]:text-fg-muted [&_th:first-child]:rounded-tl-3xl [&_th:last-child]:rounded-tr-3xl [&_td]:bg-surface [&_td]:px-5 [&_td]:py-4 [&_td]:align-middle [&_td:first-child]:rounded-l-lg [&_td:last-child]:rounded-r-lg [&_tbody_tr:last-child_td:first-child]:rounded-bl-3xl [&_tbody_tr:last-child_td:last-child]:rounded-br-3xl",
					stickyHeader && "[&_th]:sticky [&_th]:top-[var(--sticky-top,0px)] [&_th]:z-10",
					className,
				)}
				{...props}
			/>
		</div>
	);
}

/**
 * Icon button for a table row, with its name shown as a tooltip. `name` tells rows apart for screen readers.
 *
 * @example
 * <TableAction label="Revoke" name="Laptop" onClick={onRevoke}><Trash2 className="h-4 w-4" /></TableAction>
 */
export function TableAction({ label, name, ...props }: TableActionProps) {
	return (
		<Tooltip label={label}>
			<IconButton aria-label={name ? `${label}: ${name}` : label} {...props} />
		</Tooltip>
	);
}
