import type { Icon as PhosphorIcon, IconWeight } from "@phosphor-icons/react/lib";
import { createElement, forwardRef } from "react";
import type { IconProps } from "./icons-types";

function getWeight(strokeWidth: number): IconWeight {
	if (strokeWidth < 1.25) return "thin";
	if (strokeWidth < 1.75) return "light";
	if (strokeWidth <= 2) return "regular";
	return "bold";
}

export function createIcon(Glyph: PhosphorIcon, displayName: string) {
	const Icon = forwardRef<SVGSVGElement, IconProps>(
		({ size = 24, strokeWidth = 2, absoluteStrokeWidth, weight, ...props }, ref) => {
			const numericSize = Number(size);
			const scaledStrokeWidth = absoluteStrokeWidth && numericSize > 0
				? (strokeWidth * 24) / numericSize
				: strokeWidth;
			const useMediumWeight = weight === undefined && scaledStrokeWidth === 2;

			// A 4-unit stroke on Phosphor's 256-unit regular paths approximates a medium weight.
			return createElement(Glyph, {
				...(useMediumWeight && {
					stroke: props.color ?? "currentColor",
					strokeWidth: 4,
					strokeLinejoin: "round",
				}),
				...props,
				ref,
				size,
				weight: weight ?? getWeight(scaledStrokeWidth),
			});
		},
	);
	Icon.displayName = displayName;
	return Icon;
}
