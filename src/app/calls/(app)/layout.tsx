"use client";

import type { ReactNode } from "react";
import { AppLayout } from "@/plugins/app-pages";

export default function Layout({ children }: { children: ReactNode }) {
	return <AppLayout app="app-calls" layout="layout">{children}</AppLayout>;
}
