"use client";

import type { ReactNode } from "react";
import { AppLayout } from "@/plugins/app-pages";

export default function Layout({ children }: { children: ReactNode }) {
	return <AppLayout app="app-email" layout="folders/[folderId]/layout">{children}</AppLayout>;
}
