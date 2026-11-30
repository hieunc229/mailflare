import { requestError } from "@/lib/http/client-error";
import type { PluginListResponse } from "./types";

async function parse(response: Response): Promise<PluginListResponse> {
	if (!response.ok) throw requestError((await response.json().catch(() => ({}))) as { error?: unknown }, `HTTP ${response.status}`);
	return (await response.json()) as PluginListResponse;
}

export async function fetchPlugins(): Promise<PluginListResponse> {
	return parse(await fetch("/api/admin/plugins"));
}

export async function setPluginEnabled(input: { id: string; enabled: boolean }): Promise<PluginListResponse> {
	return parse(await fetch("/api/admin/plugins", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }));
}
