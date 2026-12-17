import { requestError } from "@/lib/http/client-error";
import type { PluginAction } from "@/lib/plugins/admin";
import type { ChangePlan } from "@/lib/plugins/changes-utils";
import type { PluginOverview, PluginSaveStatus } from "@/lib/plugins/list-types";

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

export type ListChangeInput = { action: "install" | "update" | "remove"; ids: string[]; keepData?: Record<string, boolean> };

/** What a change would do, judged as a whole. Nothing is saved. */
export async function planListChange(input: ListChangeInput): Promise<{ plan: ChangePlan; canSave: boolean }> {
	const response = await fetch("/api/admin/plugins/changes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...input, save: false }) });
	if (!response.ok) throw requestError((await response.json().catch(() => ({}))) as { error?: unknown }, `HTTP ${response.status}`);
	return (await response.json()) as { plan: ChangePlan; canSave: boolean };
}

/** Saves the change: one run of the plugin update workflow and one deploy, however many plugins. */
export async function saveListChange(input: ListChangeInput): Promise<PluginSaveStatus> {
	const response = await fetch("/api/admin/plugins/changes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...input, save: true }) });
	if (!response.ok) throw requestError((await response.json().catch(() => ({}))) as { error?: unknown }, `HTTP ${response.status}`);
	return ((await response.json()) as { save: PluginSaveStatus }).save;
}

/** Where the last save stands; null once its build is live. */
export async function fetchSave(): Promise<PluginSaveStatus | null> {
	const response = await fetch("/api/admin/plugins/changes", { cache: "no-store" });
	if (!response.ok) throw requestError((await response.json().catch(() => ({}))) as { error?: unknown }, `HTTP ${response.status}`);
	return ((await response.json()) as { save: PluginSaveStatus | null }).save;
}

/** Puts the list back as it was before the last change (offered when its deploy has not come after 15 minutes). */
export async function undoSave(): Promise<PluginSaveStatus> {
	const response = await fetch("/api/admin/plugins/changes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ undo: true }) });
	if (!response.ok) throw requestError((await response.json().catch(() => ({}))) as { error?: unknown }, `HTTP ${response.status}`);
	return ((await response.json()) as { save: PluginSaveStatus }).save;
}
