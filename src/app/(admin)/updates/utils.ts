import { requestError } from "@/lib/http/client-error";
import type { SystemOverview } from "@/lib/system/types";

async function parse(response: Response): Promise<SystemOverview> {
	if (!response.ok) throw requestError((await response.json().catch(() => ({}))) as { error?: unknown }, `HTTP ${response.status}`);
	return (await response.json()) as SystemOverview;
}

export async function fetchSystem(): Promise<SystemOverview> {
	return parse(await fetch("/api/admin/system"));
}

/** Looks up newer versions upstream. */
export async function checkForUpdates(): Promise<SystemOverview> {
	return parse(await fetch("/api/admin/system", { method: "POST" }));
}

export const STATUS_VARIANT = { ok: "success", warning: "warning", missing: "default", invalid: "warning" } as const;

export const KIND_ORDER = ["app", "feature", "provider", "database"] as const;

export type ReleaseResult = { pinned: { repo: string; version: string }; state: "started" | "manual"; listFile: string | null; detail: string | null };

/** Chooses a release with the option the admin picked; a refused change throws with the reason. */
export async function chooseRelease(input: { id: string; version: string; decision: string }): Promise<ReleaseResult> {
	const response = await fetch("/api/admin/system/releases", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
	if (!response.ok) throw requestError((await response.json().catch(() => ({}))) as { error?: unknown }, `HTTP ${response.status}`);
	return (await response.json()) as ReleaseResult;
}

/** Reads a plugin's older releases, so the page can offer to go back. */
export async function loadOlderReleases(id: string): Promise<void> {
	const response = await fetch("/api/admin/system/releases", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
	if (!response.ok) throw requestError((await response.json().catch(() => ({}))) as { error?: unknown }, `HTTP ${response.status}`);
}
