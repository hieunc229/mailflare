"use client";

import { redirect, usePathname } from "next/navigation";

/** Folders were renamed to labels. Old links land on the same list. */
export default function CustomFolderLayout(_props: { children: React.ReactNode }) {
	const pathname = usePathname();
	return redirect(pathname.replace(/^\/folders(?=\/)/, "/labels"));
}
