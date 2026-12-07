import type { IconWeight } from "@phosphor-icons/react/lib";
import type { ComponentType, SVGProps } from "react";

export type IconProps = Omit<SVGProps<SVGSVGElement>, "ref"> & {
	size?: string | number;
	strokeWidth?: number;
	absoluteStrokeWidth?: boolean;
	weight?: IconWeight;
};

export type LucideIcon = ComponentType<IconProps>;
export type IconNode = LucideIcon;
