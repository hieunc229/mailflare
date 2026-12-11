"use client";

import { AppPage } from "@/plugins/app-pages";

/** The guest page of a video call. The screen lives in the Cloudflare video provider; a build without it shows the "not available" notice. */
export default function Page(props: Record<string, unknown>) {
	return <AppPage app="calls-cloudflare" page="join" {...props} />;
}
