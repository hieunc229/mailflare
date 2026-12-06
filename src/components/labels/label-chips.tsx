import type { LabelChip } from "@/lib/labels/types";
import { cn } from "@/lib/utils";

/** Label names in their colour, before a subject. Long names truncate. The colour is the one chosen for the label. */
export function LabelChips({ labels, className }: { labels?: LabelChip[]; className?: string }) {
	if (!labels?.length) return null;
	return (
		<span className={cn("inline-flex min-w-0 shrink-0 items-center gap-1 align-middle", className)}>
			{labels.map((label) => (
				<span
					key={label.id}
					title={label.name}
					className="inline-block max-w-32 truncate rounded px-1.5 text-xs font-medium leading-5"
					style={{
						color: `color-mix(in srgb, ${label.color} 72%, black)`,
						backgroundColor: `color-mix(in srgb, ${label.color} 14%, white)`,
					}}
				>
					{label.name}
				</span>
			))}
		</span>
	);
}
