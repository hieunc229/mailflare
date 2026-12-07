import { cn } from "@/lib/utils";
import { Tooltip } from "../primitives/tooltip";
import { IconButton } from "./icon-button";
import type { TableActionProps, TableProps } from "./types";

/**
 * Flat table for a list of records: dividers between rows, none between columns, no outer box or side padding.
 * Scrolls sideways when the columns do not fit. Write `thead`, `tbody`, `tr`, `th` and `td` inside.
 *
 * @example
 * <Table><thead><tr><th>Name</th></tr></thead><tbody><tr><td>Laptop</td></tr></tbody></Table>
 */
export function Table({ className, ...props }: TableProps) {
	return (
		<div className="overflow-x-auto">
			<table
				className={cn(
					"w-full border-collapse text-left text-sm [&_tr]:border-b [&_tr]:border-line-subtle [&_tbody_tr:last-child]:border-0 [&_th]:py-2 [&_th]:pr-4 [&_th]:text-xs [&_th]:font-medium [&_th]:text-fg-muted [&_td]:py-3 [&_td]:pr-4 [&_td]:align-top [&_th:last-child]:pr-0 [&_td:last-child]:pr-0",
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
