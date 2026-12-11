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

export type PluginDataSummary = { pluginId: string; tables: { table: string; exists: boolean; rows: number }[]; blockedBy: string | null };

/** The rows an app keeps; the install and remove screens only ask about data that is there. */
export async function fetchPluginData(id: string): Promise<PluginDataSummary> {
	const response = await fetch(`/api/admin/plugins/data?id=${encodeURIComponent(id)}`);
	if (!response.ok) throw requestError((await response.json().catch(() => ({}))) as { error?: unknown }, `HTTP ${response.status}`);
	return (await response.json()) as PluginDataSummary;
}

/** Saves the app's data as a backup file of its own; restore it from Admin → Backups. */
export async function downloadPluginData(id: string): Promise<void> {
	const response = await fetch(`/api/admin/plugins/data/export?id=${encodeURIComponent(id)}`);
	if (!response.ok) throw requestError((await response.json().catch(() => ({}))) as { error?: unknown }, `HTTP ${response.status}`);
	const url = URL.createObjectURL(await response.blob());
	const link = document.createElement("a");
	link.href = url;
	link.download = `mailflare-${id}-data.json`;
	document.body.appendChild(link);
	link.click();
	link.remove();
	URL.revokeObjectURL(url);
}
