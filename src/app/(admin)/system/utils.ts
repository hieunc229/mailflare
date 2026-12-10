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

export const STATUS_VARIANT = { ok: "success", warning: "warning", missing: "default" } as const;

export const KIND_ORDER = ["app", "feature", "provider", "database"] as const;
