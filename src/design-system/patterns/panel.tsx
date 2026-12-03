import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cn } from "@/lib/utils";
import type { PanelProps } from "./types";

const radii = { "2xl": "rounded-2xl", "3xl": "rounded-3xl" } as const;
const paddings = { none: "", md: "p-5", lg: "p-6" } as const;

/**
 * White rounded container for a group of content.
 *
 * @example
 * <Panel className="divide-y divide-line-subtle"><PanelSection title="Appearance">…</PanelSection></Panel>
 */
export function Panel({ radius = "3xl", padding = "lg", asChild = false, className, ...props }: PanelProps) {
	const Comp: React.ElementType = asChild ? Slot : "div";
	return <Comp className={cn(radii[radius], "bg-surface", paddings[padding], className)} {...props} />;
}
