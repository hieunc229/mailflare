import sdkPackage from "../../plugins/sdk/package.json";
import { dialectOf, quoteIdentifier } from "@/db/introspect";
import { isMissingTableError } from "@/lib/database-errors";
import { dependencyMap } from "../../../scripts/resolve-plugins-utils.mjs";
import { readListFile, repositoryTarget, writeListFile } from "./github-list";
import type { CatalogPlugin } from "./list-types";
import { fetchPluginIndex } from "./plugin-index";
import type { PluginIndexEntry } from "./plugin-index-types";
import { indexEntry } from "./plugin-index-utils";
import { assessRelease, compareVersionStrings, GOES_AHEAD, takenAddresses, versionOfTag, type PluginRelease, type ReleaseAssessment, type ReleaseOptionId } from "./releases-utils";
import { createPluginStorage } from "./storage";
import { parseListText, PLUGIN_ORGANIZATION, serializeListFile, withPluginVersion } from "./list-utils";
import { catalog } from "./sync";

export const SDK_VERSION = (sdkPackage as { version: string }).version;
const API = "https://api.github.com";
const RAW = "https://raw.githubusercontent.com";
const TIMEOUT_MS = 8000;
/** Releases read per plugin; details (manifest, migration files) only for these. */
const MAX_RELEASES = 8;
const DAY_MS = 86_400_000;

export type PluginReleases = {
	repository: string;
	releases: PluginRelease[];
	error: string | null;
	/** Only the latest release, from the plugin list: older ones are read from the repository when asked for. */
	fromList?: boolean;
};
export type ReleaseSnapshot = { checkedAt: string; plugins: Record<string, PluginReleases> };

const store = (env: CloudflareEnv) => createPluginStorage(env, "$core");

async function getJson<T>(url: string, fetcher: typeof fetch): Promise<T | null> {
	try {
		const response = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: "application/vnd.github+json", "User-Agent": "mailflare" } });
		return response.ok ? ((await response.json()) as T) : null;
	} catch {
		return null;
	}
}

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

/** The addresses a manifest's `app` block claims; nothing when it is not an app. */
function appClaims(app: { href?: unknown; pages?: unknown; routes?: unknown } | undefined): Pick<PluginRelease, "app"> {
	return app && typeof app.href === "string" ? { app: { href: app.href, pages: strings(app.pages), routes: strings(app.routes) } } : {};
}

/** Reads a repository's published releases (newest first). Public data only: nothing about this installation is sent. */
export async function fetchPluginReleases(repository: string, fetcher: typeof fetch = fetch): Promise<PluginReleases> {
	const list = await getJson<{ tag_name: string; body: string | null; draft: boolean; prerelease: boolean; published_at: string | null }[]>(`${API}/repos/${repository}/releases?per_page=${MAX_RELEASES * 2}`, fetcher);
	if (!list) return { repository, releases: [], error: "The releases could not be read" };
	const published = list.filter((release) => !release.draft && !release.prerelease && versionOfTag(release.tag_name)).slice(0, MAX_RELEASES);
	const releases = await Promise.all(published.map(async (release): Promise<PluginRelease | null> => {
		const manifest = await getJson<{ version?: string; mailflare?: { mailflare?: string; sdk?: string; requires?: unknown; app?: { href?: unknown; pages?: unknown; routes?: unknown } } }>(`${RAW}/${repository}/${release.tag_name}/package.json`, fetcher);
		const version = versionOfTag(release.tag_name) as string;
		if (!manifest || (manifest.version && manifest.version !== version)) return null;
		let requires: Record<string, string> = {};
		try {
			requires = dependencyMap(manifest.mailflare?.requires);
		} catch {
			return null;
		}
		const tree = await getJson<{ tree?: { path: string }[] }>(`${API}/repos/${repository}/git/trees/${encodeURIComponent(release.tag_name)}?recursive=1`, fetcher);
		const migrations = (tree?.tree ?? []).flatMap((entry) => (/^migrations\/sqlite\/([^/]+)\.sql$/.exec(entry.path)?.[1] ? [/^migrations\/sqlite\/([^/]+)\.sql$/.exec(entry.path)?.[1] as string] : [])).sort();
		return { version, tag: release.tag_name, notes: release.body ?? "", publishedAt: release.published_at, mailflare: manifest.mailflare?.mailflare ?? null, sdk: manifest.mailflare?.sdk ?? null, requires, ...appClaims(manifest.mailflare?.app), migrations };
	}));
	return { repository, releases: releases.filter((release): release is PluginRelease => !!release), error: null };
}

/** Plugins that publish releases: those whose manifest names a repository. */
export const releasePlugins = (): (CatalogPlugin & { repository: string })[] => catalog.available.filter((plugin): plugin is CatalogPlugin & { repository: string } => !!plugin.repository);

export async function readReleases(env: CloudflareEnv): Promise<ReleaseSnapshot | null> {
	return (await store(env).get<ReleaseSnapshot>("releases", "latest").catch(() => null))?.data ?? null;
}

/**
 * The listed release as a plugin's only release. One older than the installed version is left out: going back needs
 * the release's migration files, which only the repository has.
 */
function listedReleases(entry: PluginIndexEntry, installedVersion: string): PluginReleases {
	const { repository, version, publishedAt, notes, mailflare, sdk, requires } = entry;
	const release = { version, tag: `v${version}`, notes, publishedAt, mailflare, sdk, requires, migrations: [] };
	return { repository, releases: compareVersionStrings(version, installedVersion) >= 0 ? [release] : [], error: null, fromList: true };
}

/** Reads one plugin's releases from its repository and keeps them: the older releases, when the admin asks. */
export async function loadOlderReleases(env: CloudflareEnv, id: string, fetcher: typeof fetch = fetch): Promise<PluginReleases> {
	const plugin = releasePlugins().find((candidate) => candidate.id === id);
	if (!plugin) throw new ReleaseError("This plugin does not publish releases", 404);
	const read = await fetchPluginReleases(plugin.repository, fetcher);
	if (read.error) throw new ReleaseError(read.error, 502);
	const saved = (await readReleases(env)) ?? { checkedAt: new Date().toISOString(), plugins: {} };
	await store(env).put("releases", "latest", { ...saved, plugins: { ...saved.plugins, [id]: read } });
	return read;
}

/** Reads every plugin's releases and keeps the answer; the daily job calls this, and the admin's refresh button. */
export async function refreshReleases(env: CloudflareEnv, now: Date = new Date(), fetcher: typeof fetch = fetch): Promise<ReleaseSnapshot> {
	const [saved, index] = await Promise.all([readReleases(env), fetchPluginIndex(fetcher)]);
	const plugins: ReleaseSnapshot["plugins"] = {};
	for (const plugin of releasePlugins()) {
		const listed = indexEntry(index, plugin);
		if (listed) {
			plugins[plugin.id] = listedReleases(listed, plugin.version);
			continue;
		}
		const read = await fetchPluginReleases(plugin.repository, fetcher);
		const previous = saved?.plugins[plugin.id];
		// A failed check keeps the last good answer.
		plugins[plugin.id] = read.error && previous?.releases.length ? { ...previous, error: read.error } : read;
	}
	const snapshot = { checkedAt: now.toISOString(), plugins };
	await store(env).put("releases", "latest", snapshot).catch((error) => console.error("Saving the plugin releases failed", error));
	return snapshot;
}

/** Daily job: refresh when the saved answer is a day old. Reading releases never changes anything. */
export async function refreshReleasesIfDue(env: CloudflareEnv, now: Date = new Date()): Promise<void> {
	if (!releasePlugins().length) return;
	const saved = await readReleases(env);
	if (saved && now.getTime() - Date.parse(saved.checkedAt) < DAY_MS) return;
	await refreshReleases(env, now);
}

/** The newest migration this plugin has applied here (names sort in order), or null. */
export async function newestAppliedMigration(db: D1Database, pluginId: string): Promise<string | null> {
	try {
		const rows = (await db.prepare(`SELECT name FROM ${quoteIdentifier(dialectOf(db), "plugin_migrations")} WHERE plugin_id = ?`).bind(pluginId).all<{ name: string }>()).results;
		return rows.map((row) => row.name).sort().at(-1) ?? null;
	} catch (error) {
		if (isMissingTableError(error)) return null;
		throw error;
	}
}

export async function assessPluginRelease(env: CloudflareEnv, id: string, version: string, snapshot?: ReleaseSnapshot | null, fetcher: typeof fetch = fetch): Promise<ReleaseAssessment> {
	const installed = catalog.available.find((plugin) => plugin.id === id);
	if (!installed?.repository) throw new ReleaseError("This plugin does not publish releases", 404);
	const saved = snapshot ?? (await readReleases(env)) ?? (await refreshReleases(env));
	let release = saved.plugins[id]?.releases.find((candidate) => candidate.version === version);
	// The daily check may have replaced older releases the admin had loaded with the listed one.
	if (!release && saved.plugins[id]?.fromList) release = (await fetchPluginReleases(installed.repository, fetcher)).releases.find((candidate) => candidate.version === version);
	if (!release) throw new ReleaseError(`Release ${version} of ${installed.name} was not found; refresh the releases`, 404);
	return assessRelease({ release, installed, appliedMigration: await newestAppliedMigration(env.DB_PRIMARY ?? env.DB, id), all: catalog.available, coreVersion: catalog.coreVersion, sdkVersion: SDK_VERSION, taken: takenAddresses(catalog) });
}

export class ReleaseError extends Error {
	constructor(message: string, readonly status: number, readonly assessment?: ReleaseAssessment) {
		super(message);
	}
}

export type ReleaseChange = { pinned: { repo: string; version: string }; state: "committed" | "manual"; listFile: string; detail: string | null };

/**
 * Sets a plugin to a release in the list file. The next build downloads exactly that release and its new migrations run
 * after the deploy (only while the plugin is on). Refuses, changing nothing, unless the admin picked an option that goes ahead.
 */
export async function changeReleasePin(env: CloudflareEnv, id: string, version: string, decision: ReleaseOptionId | undefined, fetcher: typeof fetch = fetch): Promise<ReleaseChange> {
	const assessment = await assessPluginRelease(env, id, version, undefined, fetcher);
	if (assessment.direction === "same") throw new ReleaseError(`${version} is already installed`, 409, assessment);
	if (!assessment.fits) throw new ReleaseError("This release does not fit this installation. See the options.", 409, assessment);
	const needsAnswer = assessment.options.find((option) => GOES_AHEAD.includes(option.id));
	if (!decision || !GOES_AHEAD.includes(decision) || !assessment.options.some((option) => option.id === decision) || !needsAnswer) throw new ReleaseError("Choose an option to go ahead.", 409, assessment);
	const plugin = catalog.available.find((candidate) => candidate.id === id) as CatalogPlugin;
	const repo = plugin.repository as string;
	const target = repositoryTarget(env);
	const organization = catalog.organization ?? PLUGIN_ORGANIZATION;
	const edit = (current: Record<string, string | null> | null) => withPluginVersion(current, plugin, version, catalog.available, organization);
	if ("reason" in target) return { pinned: { repo, version }, state: "manual", listFile: serializeListFile(edit(null)), detail: `${target.reason}. Add this plugin entry to mailflare.config.json by hand and redeploy.` };
	const existing = await readListFile(target, fetcher);
	let current: Record<string, string | null> | null = null;
	if (existing) {
		try {
			current = parseListText(existing.text);
		} catch {
			throw new ReleaseError("mailflare.config.json in the repository is not valid; fix or delete it", 409);
		}
	}
	const text = serializeListFile(edit(current), existing?.text);
	await writeListFile(target, text, existing?.sha ?? null, fetcher);
	return { pinned: { repo, version }, state: "committed", listFile: text, detail: null };
}
