import { dependencyMap } from "../../../scripts/resolve-plugins-utils.mjs";
import type { CatalogPlugin } from "@/lib/plugins/list-types";
import { fetchPluginIndex } from "@/lib/plugins/plugin-index";
import { indexEntry } from "@/lib/plugins/plugin-index-utils";
import { createPluginStorage } from "@/lib/plugins/storage";
import { versionOfTag } from "../plugins/releases-utils";
import { keepLastGood, type UpstreamItem } from "./versions";

const API = "https://api.github.com";
const RAW = "https://raw.githubusercontent.com";
/** The repository of the system itself, and of every package that has no repository of its own. */
const SYSTEM_REPOSITORY = "coworkinc/mailflare";
const TIMEOUT_MS = 8000;

export type UpstreamSnapshot = { checkedAt: string; systemVersion: string | null; items: UpstreamItem[] };

async function readJson(url: string, fetcher: typeof fetch): Promise<Record<string, unknown> | null> {
	try {
		const response = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: "application/vnd.github+json, application/json", "User-Agent": "mailflare" } });
		return response.ok ? ((await response.json()) as Record<string, unknown>) : null;
	} catch {
		return null;
	}
}

/** The tag of a repository's latest published release (never a draft or a pre-release), or null when it has none or it cannot be read. */
async function latestReleaseTag(repository: string, fetcher: typeof fetch): Promise<string | null> {
	const release = await readJson(`${API}/repos/${repository}/releases/latest`, fetcher);
	const tag = release?.tag_name;
	return typeof tag === "string" && versionOfTag(tag) ? tag : null;
}

/**
 * Reads the newest versions from GitHub releases, not from the files on a branch: a version counts as available only
 * once its repository has published a release for it. Plugins in the published plugin list (built from those releases)
 * are read from it in one request; the rest are asked one by one. The system and every package without a repository of its own
 * are read at the system's latest release; a plugin with its own repository is read at that repository's latest
 * release. Only public release data and manifests are fetched, and nothing about this installation is sent.
 * Whatever cannot be read (no release yet, a manifest that does not match its tag) is left out.
 */
export async function fetchUpstream(available: Pick<CatalogPlugin, "id" | "package" | "repository">[], now: Date = new Date(), fetcher: typeof fetch = fetch): Promise<UpstreamSnapshot> {
	const tags = new Map<string, Promise<string | null>>();
	const tagOf = (repository: string) => {
		if (!tags.has(repository)) tags.set(repository, latestReleaseTag(repository, fetcher));
		return tags.get(repository) as Promise<string | null>;
	};
	const [systemTag, index] = await Promise.all([tagOf(SYSTEM_REPOSITORY), fetchPluginIndex(fetcher)]);
	const items = (await Promise.all(available.map(async (plugin): Promise<UpstreamItem | null> => {
		const listed = indexEntry(index, plugin);
		if (listed) return { id: plugin.id, version: listed.version, mailflare: listed.mailflare, requires: listed.requires };
		const own = plugin.repository && plugin.repository !== SYSTEM_REPOSITORY ? plugin.repository : null;
		const tag = own ? await tagOf(own) : systemTag;
		if (!tag || (!own && !plugin.package)) return null;
		const manifest = await readJson(own ? `${RAW}/${own}/${tag}/package.json` : `${RAW}/${SYSTEM_REPOSITORY}/${tag}/packages/${plugin.package}/package.json`, fetcher);
		const info = manifest?.mailflare as { id?: string; mailflare?: string; requires?: unknown } | undefined;
		if (!manifest || !info || typeof manifest.version !== "string") return null;
		// A plugin's own release must carry the version its tag names; anything else is a mislabelled release.
		if (own && manifest.version !== versionOfTag(tag)) return null;
		try {
			return { id: plugin.id, version: manifest.version, mailflare: info.mailflare ?? null, requires: dependencyMap(info.requires) };
		} catch {
			return null;
		}
	}))).filter((item): item is UpstreamItem => !!item);
	return { checkedAt: now.toISOString(), systemVersion: systemTag ? versionOfTag(systemTag) : null, items };
}

const store = (env: CloudflareEnv) => createPluginStorage(env, "$core");

export async function readUpstream(env: CloudflareEnv): Promise<UpstreamSnapshot | null> {
	return (await store(env).get<UpstreamSnapshot>("upstream", "latest").catch(() => null))?.data ?? null;
}

export async function refreshUpstream(env: CloudflareEnv, available: Pick<CatalogPlugin, "id" | "package" | "repository">[]): Promise<UpstreamSnapshot> {
	const [fetched, previous] = await Promise.all([fetchUpstream(available), readUpstream(env)]);
	const snapshot = keepLastGood(fetched, previous, available.map((plugin) => plugin.id));
	await store(env).put("upstream", "latest", snapshot).catch((error) => console.error("Saving the upstream versions failed", error));
	return snapshot;
}
