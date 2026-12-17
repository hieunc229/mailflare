import type * as Menu from "@radix-ui/react-dropdown-menu";
import type { ButtonHTMLAttributes, ComponentPropsWithoutRef, HTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

export type PanelProps = HTMLAttributes<HTMLElement> & {
	radius?: "2xl" | "3xl";
	padding?: "none" | "md" | "lg";
	asChild?: boolean;
};

export type PageHeaderProps = {
	title: ReactNode;
	description?: ReactNode;
	/** Detail beyond the one-line description, behind an info icon. */
	info?: string;
	className?: string;
};

export type SectionHeadingProps = PageHeaderProps & { level?: 2 | 3 };

export type PanelSectionProps = PageHeaderProps & { children: ReactNode; id?: string };

/** A group of settings: a stack of `Section` tiles, with an optional level-2 heading above. */
export type SectionGroupProps = Partial<PageHeaderProps> & { children: ReactNode; id?: string };

/** One tile of a `SectionGroup`. */
export type SectionProps = PageHeaderProps & { children: ReactNode; id?: string };

export type SettingRowProps = {
	label: ReactNode;
	htmlFor?: string;
	description?: ReactNode;
	/** Detail beyond the one-line description, behind an info icon. */
	info?: string;
	wide?: boolean;
	children: ReactNode;
	className?: string;
};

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
	icon?: ReactNode;
};

export type DropdownMenuCheckboxItemProps = ComponentPropsWithoutRef<typeof Menu.CheckboxItem>;

export type DropdownMenuLabelProps = ComponentPropsWithoutRef<typeof Menu.Label>;

export type DropdownMenuSeparatorProps = ComponentPropsWithoutRef<typeof Menu.Separator>;

export type DropdownMenuSubTriggerProps = ComponentPropsWithoutRef<typeof Menu.SubTrigger> & {
	icon?: ReactNode;
};

export type DropdownMenuSubContentProps = ComponentPropsWithoutRef<typeof Menu.SubContent> & {
	variant?: "default" | "raised";
};

export type ToolbarProps = HTMLAttributes<HTMLDivElement> & {
	"aria-label": string;
};

export type ToolbarButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label" | "children"> & {
	/** Accessible name, and the tooltip unless `hint` is given. */
	label: string;
	/** Tooltip text when it differs from the name, such as one naming a shortcut. */
	hint?: string;
	icon: ReactNode;
	destructive?: boolean;
	/** Small badge on the icon; hidden when 0. */
	count?: number;
	tooltipClassName?: string;
};

export type ToolbarAction = {
	id: string;
	label: string;
	hint?: string;
	icon: ReactNode;
	onSelect: () => void;
	/** A divider is drawn where the group changes. */
	group?: string;
	disabled?: boolean;
	destructive?: boolean;
	count?: number;
};

export type ToolbarOverflowProps = {
	/** In priority order: what does not fit moves into the menu. */
	actions: ToolbarAction[];
	moreLabel: string;
	/** Menu items that always stay in the menu, after the overflowed actions. */
	children?: ReactNode;
	disabled?: boolean;
	className?: string;
};

export type TableProps = ComponentPropsWithoutRef<"table"> & {
	/** Keep the header row at the top of the scrolling page, below whatever sticks above it (set the CSS variable `--sticky-top` on a parent). The table then no longer scrolls sideways on its own. */
	stickyHeader?: boolean;
};

export type TableActionProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "name"> & { label: string; name?: string };

export type EditableRowProps = Pick<InputHTMLAttributes<HTMLInputElement>, "type" | "required" | "maxLength" | "list" | "autoComplete"> & {
	/** Detail beyond the one-line description, behind an info icon. */
	info?: string;
	id: string;
	label: ReactNode;
	description?: ReactNode;
	value: string;
	placeholder?: string;
	multiline?: boolean;
	disabled?: boolean;
	onSave: (value: string) => void | Promise<void>;
};

export type PreviewProps = {
	/** `auto` follows the current theme; `system` is half light, half dark. */
	tone?: "auto" | "light" | "dark" | "system";
	layout?: "message" | "columns" | "rows";
};

export type ChoicePickerProps<Value extends string> = {
	/** Names the group for screen readers. */
	label: string;
	value: Value;
	options: { value: Value; label: string; preview: ReactNode }[];
	onChange: (value: Value) => void;
};
