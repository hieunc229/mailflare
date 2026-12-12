"use client";

import { AppPage } from "@/plugins/app-pages";

export default function Page(props: Record<string, unknown>) {
	return <AppPage app="app-launcher" page="launcher" {...props} />;
}
