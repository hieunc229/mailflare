"use client";

import { Toaster } from "react-hot-toast";
import { useIsMobile } from "./sidebar-mobile-utils";

/** The app's react-hot-toast outlet: themed for light and dark, at the top on phones. */
export function AppToaster() {
	const mobile = useIsMobile();
	return (
		<Toaster
			position={mobile ? "top-center" : "bottom-left"}
			containerClassName="text-sm"
			containerStyle={mobile ? { top: "max(1rem, env(safe-area-inset-top))" } : undefined}
			toastOptions={{ style: { background: "var(--color-surface)", color: "var(--color-fg)" } }}
		/>
	);
}
