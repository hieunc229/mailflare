"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { getLegacySettingsHref } from "@/components/settings/settings-modal-utils";

/** Settings live in a modal; old `/settings/...` URLs open it over the inbox. */
export default function SettingsLayout() {
	const pathname = usePathname();
	const router = useRouter();

	useEffect(() => {
		router.replace(getLegacySettingsHref(pathname, window.location.search, window.location.hash));
	}, [pathname, router]);

	return null;
}
