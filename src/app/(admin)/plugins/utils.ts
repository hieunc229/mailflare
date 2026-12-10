import { requestError } from "@/lib/http/client-error";
import type { PluginAction } from "@/lib/plugins/admin";
import type { PluginOverview } from "./types";

async function parse(response: Response): Promise<PluginOverview> {
	if (!response.ok) throw requestError((await response.json().catch(() => ({}))) as { error?: unknown }, `HTTP ${response.status}`);
	return (await response.json()) as PluginOverview;
}

export async function fetchPlugins(): Promise<PluginOverview> {
	return parse(await fetch("/api/admin/plugins"));
}

export async function changePlugin(input: { id: string; action: PluginAction; keepData?: boolean }): Promise<PluginOverview> {
	return parse(await fetch("/api/admin/plugins", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }));
}

/** "Remove data": drops the tables of an app that is switched off. Answers with the new plugin list. */
export async function removePluginData(id: string): Promise<PluginOverview> {
	const response = await fetch("/api/admin/plugins/data", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
	if (!response.ok) throw requestError((await response.json().catch(() => ({}))) as { error?: unknown }, `HTTP ${response.status}`);
	return fetchPlugins();
}
