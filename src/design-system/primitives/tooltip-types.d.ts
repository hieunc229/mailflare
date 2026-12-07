import type { ReactNode } from "react";

export type TooltipProps = {
	label: null | string;
	children: ReactNode;
	className?: string;
	placement?: "auto" | "right";
	/** Off for triggers whose only job is to show the tooltip, so a tap or click keeps it open. */
	closeOnClick?: boolean;
};

export type TooltipPosition = {
	left: number;
	top: number;
};
