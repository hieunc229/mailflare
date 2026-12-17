import { permanentRedirect } from "next/navigation";

/** Old /system/<app> addresses now live under /updates. */
export default async function SystemSubpageRedirect({ params }: { params: Promise<{ path: string[] }> }) {
	const { path } = await params;
	permanentRedirect(`/updates/${path.map(encodeURIComponent).join("/")}`);
}
