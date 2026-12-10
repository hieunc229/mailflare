import { dependencyMap } from "../../../scripts/resolve-plugins-utils.mjs";
import type { CatalogPlugin } from "@/lib/plugins/list-types";
import { createPluginStorage } from "@/lib/plugins/storage";
import type { UpstreamItem } from "./versions";

const RAW = "https://raw.githubusercontent.com/hieunc229/mailflare/main";
const TIMEOUT_MS = 8000;

export type UpstreamSnapshot = { checkedAt: string; systemVersion: string | null; items: UpstreamItem[] };

async function readJson(url: string, fetcher: typeof fetch): Promise<Record<string, unknown> | null> {
	try {
		const response = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: "application/json" } });
		return response.ok ? ((await response.json()) as Record<string, unknown>) : null;
	} catch {
		return null;
	}
}

/**
 * Reads the versions of the system and of every package from the upstream repository. Only package manifests are
 * fetched, and nothing about this installation is sent. A package that cannot be read is left out.
 */
export async function fetchUpstream(available: Pick<CatalogPlugin, "id" | "package">[], now: Date = new Date(), fetcher: typeof fetch = fetch): Promise<UpstreamSnapshot> {
	const system = await readJson(`${RAW}/package.json`, fetcher);
	const items = (await Promise.all(available.map(async (plugin): Promise<UpstreamItem | null> => {
		if (!plugin.package) return null;
		const manifest = await readJson(`${RAW}/packages/${plugin.package}/package.json`, fetcher);
		const info = manifest?.mailflare as { id?: string; mailflare?: string; requires?: unknown } | undefined;
		if (!manifest || !info || typeof manifest.version !== "string") return null;
		try {
			return { id: plugin.id, version: manifest.version, mailflare: info.mailflare ?? null, requires: dependencyMap(info.requires) };
		} catch {
			return null;
		}
	}))).filter((item): item is UpstreamItem => !!item);
	return { checkedAt: now.toISOString(), systemVersion: typeof system?.version === "string" ? system.version : null, items };
}

const store = (env: CloudflareEnv) => createPluginStorage(env, "$core");

export async function readUpstream(env: CloudflareEnv): Promise<UpstreamSnapshot | null> {
	return (await store(env).get<UpstreamSnapshot>("upstream", "latest").catch(() => null))?.data ?? null;
}

export async function refreshUpstream(env: CloudflareEnv, available: Pick<CatalogPlugin, "id" | "package">[]): Promise<UpstreamSnapshot> {
	const snapshot = await fetchUpstream(available);
	await store(env).put("upstream", "latest", snapshot).catch((error) => console.error("Saving the upstream versions failed", error));
	return snapshot;
}
