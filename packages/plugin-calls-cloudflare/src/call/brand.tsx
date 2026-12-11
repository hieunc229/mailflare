"use client";

import { useState } from "react";
import { useBranding } from "@mailflare/plugin-sdk/host/components/branding-provider";

const FALLBACK_ICON = "/icon-96.png";

/** The installation's icon and name, for the top left of the call screens. The icon falls back to the default one if it cannot load. */
export function Brand() {
	const branding = useBranding();
	const [failedUrl, setFailedUrl] = useState<string | null>(null);
	const src = failedUrl === branding.iconUrl ? FALLBACK_ICON : branding.iconUrl;
	return (
		<div className="flex min-w-0 items-center gap-2">
			<img src={src} alt="" className="size-7 shrink-0 object-contain" onError={() => setFailedUrl(branding.iconUrl)} />
			<span className="truncate text-base font-semibold text-fg">{branding.appName}</span>
		</div>
	);
}
