import { cn } from "@/lib/utils";

/**
 * An app's icon image. Decorative: put the app's name next to it.
 *
 * @example
 * <AppIcon src="/app-icons/app-email.png" />
 */
export function AppIcon({ src, className }: { src: string; className?: string }) {
	return <img src={src} alt="" className={cn("size-16 md:size-20 object-contain", className)} />;
}
