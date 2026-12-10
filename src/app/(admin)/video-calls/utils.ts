import { requestError } from "@/lib/http/client-error";

export type VideoSettings = { providers: { provider: string; name: string }[]; chosen: string | null };

async function parse(response: Response): Promise<VideoSettings> {
	if (!response.ok) throw requestError((await response.json().catch(() => ({}))) as { error?: unknown }, `HTTP ${response.status}`);
	return (await response.json()) as VideoSettings;
}

export async function fetchVideoSettings(): Promise<VideoSettings> {
	return parse(await fetch("/api/video-calls/settings"));
}

export async function saveVideoProvider(provider: string | null): Promise<VideoSettings> {
	return parse(await fetch("/api/video-calls/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider }) }));
}
