export type VideoSettings = { providers: { provider: string; name: string; pluginId: string | null }[]; chosen: string | null };

async function parse(response: Response): Promise<VideoSettings> {
	if (!response.ok) {
		const body = (await response.json().catch(() => ({}))) as { error?: unknown };
		throw new Error(typeof body.error === "string" ? body.error : `HTTP ${response.status}`);
	}
	return (await response.json()) as VideoSettings;
}

export async function fetchVideoSettings(): Promise<VideoSettings> {
	return parse(await fetch("/api/calls/settings"));
}

export async function saveVideoProvider(provider: string | null): Promise<VideoSettings> {
	return parse(await fetch("/api/calls/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider }) }));
}
