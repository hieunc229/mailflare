import type * as Menu from "@radix-ui/react-dropdown-menu";
import type { ButtonHTMLAttributes, ComponentPropsWithoutRef, HTMLAttributes, ReactNode } from "react";

export type PanelProps = HTMLAttributes<HTMLElement> & {
	radius?: "2xl" | "3xl";
	padding?: "none" | "md" | "lg";
	asChild?: boolean;
};

export type PageHeaderProps = {
	title: ReactNode;
	description?: ReactNode;
	className?: string;
};

export type SectionHeadingProps = PageHeaderProps & { level?: 2 | 3 };

export type PanelSectionProps = PageHeaderProps & { children: ReactNode; id?: string };

export type FieldProps = {
	label: ReactNode;
	htmlFor: string;
	hint?: ReactNode;
	spacing?: "sm" | "md";
	children: ReactNode;
	className?: string;
};

export type AlertProps = HTMLAttributes<HTMLDivElement> & {
	tone: "danger" | "warning" | "success";
	shape?: "inline" | "banner";
};

export type SlotDivProps = HTMLAttributes<HTMLElement> & { asChild?: boolean };

export type SpinnerProps = {
	size?: "sm" | "md" | "lg";
	className?: string;
};

export type ProgressBarProps = Omit<HTMLAttributes<HTMLDivElement>, "children" | "aria-label"> & {
	/** 0 to 100. */
	value: number;
	"aria-label": string;
};

export type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> & {
	"aria-label": string;
};

export type DropdownMenuContentProps = ComponentPropsWithoutRef<typeof Menu.Content> & {
	variant?: "default" | "raised";
};

export type DropdownMenuItemProps = ComponentPropsWithoutRef<typeof Menu.Item> & {
	destructive?: boolean;
};
