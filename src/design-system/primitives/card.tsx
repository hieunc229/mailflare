import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Section separated by a top border.
 *
 * @example
 * <Card><CardHeader><CardTitle>Limits</CardTitle></CardHeader></Card>
 */
export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
	return (
		<div
			data-setting-block=""
			className={cn(
				"border-t border-neutral-200",
				className,
			)}
			{...props}
		/>
	);
}

/**
 * Title block of a Card.
 *
 * @example
 * <CardHeader><CardTitle>Limits</CardTitle></CardHeader>
 */
export function CardHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
	return <div className={cn("flex flex-col gap-1.5 py-6", className)} {...props} />;
}

/**
 * Card heading.
 *
 * @example
 * <CardTitle>Limits</CardTitle>
 */
export function CardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
	return <h3 className={cn("text-lg font-semibold leading-none", className)} {...props} />;
}

/**
 * Muted text under a CardTitle.
 *
 * @example
 * <CardDescription>Applies to every mailbox.</CardDescription>
 */
export function CardDescription({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
	return <p className={cn("text-sm text-neutral-500", className)} {...props} />;
}

/**
 * Body of a Card.
 *
 * @example
 * <CardContent className="pt-6">{children}</CardContent>
 */
export function CardContent({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
	return <div className={cn("pb-0", className)} {...props} />;
}
