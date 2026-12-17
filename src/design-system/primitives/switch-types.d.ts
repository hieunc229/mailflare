import type { ButtonHTMLAttributes } from "react";

export type SwitchProps = Omit<
	ButtonHTMLAttributes<HTMLButtonElement>,
	"onChange" | "role"
> & {
	checked: boolean;
	/** `sm` is a compact switch for cards and dense rows. */
	size?: "sm" | "md";
	onCheckedChange: (checked: boolean) => void;
};
