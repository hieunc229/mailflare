"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "@/components/icons";
import * as React from "react";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/components/language-provider";

/**
 * Modal root (Radix).
 *
 * @example
 * <Dialog open={open} onOpenChange={setOpen}><DialogContent>…</DialogContent></Dialog>
 */
export const Dialog = DialogPrimitive.Root;
/**
 * Element that opens a Dialog.
 *
 * @example
 * <DialogTrigger asChild><Button>Open</Button></DialogTrigger>
 */
export const DialogTrigger = DialogPrimitive.Trigger;
/**
 * Element that closes a Dialog.
 *
 * @example
 * <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
 */
export const DialogClose = DialogPrimitive.Close;

/**
 * Centred modal panel with overlay and close button.
 *
 * @example
 * <DialogContent className="sm:max-w-[440px]">…</DialogContent>
 */
export function DialogContent({
	className,
	children,
	closeLabel,
	overlayClassName,
	closeClassName,
	showCloseButton = true,
	...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & { closeLabel?: string; overlayClassName?: string; closeClassName?: string; showCloseButton?: boolean }) {
	const { t } = useLanguage();
	return (
		<DialogPrimitive.Portal>
			<DialogPrimitive.Overlay className={cn("dialog-overlay fixed inset-0 z-50 bg-black/35", overlayClassName)} />
			<DialogPrimitive.Content
				className={cn(
					"dialog-content fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[min(520px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl bg-canvas p-6 shadow-xl",
					className,
				)}
				{...props}
			>
				{children}
				{showCloseButton && <DialogPrimitive.Close className={cn("absolute right-4 top-4 rounded-full p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900", closeClassName)}>
					<X className="h-4 w-4" />
					<span className="sr-only">{closeLabel ?? t("navigation.close")}</span>
				</DialogPrimitive.Close>}
			</DialogPrimitive.Content>
		</DialogPrimitive.Portal>
	);
}

/**
 * Title area of a dialog.
 *
 * @example
 * <DialogHeader><DialogTitle>New template</DialogTitle></DialogHeader>
 */
export function DialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
	return <div className={cn("mb-5 space-y-1.5", className)} {...props} />;
}

/**
 * Required accessible dialog name.
 *
 * @example
 * <DialogTitle>New template</DialogTitle>
 */
export function DialogTitle({
	className,
	...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>) {
	return <DialogPrimitive.Title className={cn("text-lg font-semibold text-neutral-900", className)} {...props} />;
}

/**
 * Muted text under a DialogTitle.
 *
 * @example
 * <DialogDescription>Original message source.</DialogDescription>
 */
export function DialogDescription({
	className,
	...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>) {
	return <DialogPrimitive.Description className={cn("text-sm text-neutral-500", className)} {...props} />;
}
