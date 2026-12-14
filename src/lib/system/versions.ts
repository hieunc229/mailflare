import type { CatalogPlugin } from "@/lib/plugins/list-types";
import { dependencyMap, satisfies } from "../../../scripts/resolve-plugins-utils.mjs";

export type Compatibility = { ok: boolean; problems: string[] };

type Versioned = Pick<CatalogPlugin, "id" | "name" | "version" | "mailflare" | "requires" | "requiresRanges" | "uses" | "usesRanges">;

/**
 * Whether the installed versions of the system and of everything this item depends on fall in the ranges it
 * states. A missing range counts as compatible. Hard problems are reported by the build already; this shows them
 * to the admin. An unmet soft (`uses`) range only means that link is off.
 */
export function checkCompatibility(item: Versioned, all: Versioned[], systemVersion: string, inBuild: (id: string) => boolean): Compatibility {
	const problems: string[] = [];
	if (item.mailflare && !satisfies(systemVersion, item.mailflare)) problems.push(`Needs Mailflare ${item.mailflare}; this is ${systemVersion}`);
	const check = (ranges: Record<string, string> | undefined, ids: string[] | undefined, soft: boolean) => {
		for (const id of ids ?? []) {
			const other = all.find((candidate) => candidate.id === id);
			const range = dependencyMap(ranges)[id] ?? "*";
			if (!other || !inBuild(id)) {
				if (!soft) problems.push(`Needs ${other?.name ?? id}, which is not in this build`);
				continue;
			}
			if (!satisfies(other.version, range)) problems.push(`${soft ? "Works better with" : "Needs"} ${other.name} ${range}; this is ${other.version}`);
		}
	};
	check(item.requiresRanges, item.requires, false);
	check(item.usesRanges, item.uses, true);
	return { ok: problems.length === 0, problems };
}

export type UpstreamItem = { id: string; version: string; mailflare: string | null; requires: Record<string, string> };

export type UpdateStatus = {
	/** A newer version exists upstream. */
	available: string | null;
	/** Things that must update first: the system, or other items the new version needs. */
	after: string[];
};

export function isNewer(candidate: string, current: string): boolean {
	const parse = (value: string) => value.split(".").map((part) => Number.parseInt(part, 10) || 0);
	const [a, b] = [parse(candidate), parse(current)];
	for (let i = 0; i < 3; i += 1) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
	return false;
}

/** Whether an item has a newer upstream version, and what has to update before it can. */
export function updateStatus(item: Pick<CatalogPlugin, "id" | "version">, upstream: UpstreamItem | undefined, installed: Pick<CatalogPlugin, "id" | "name" | "version">[], systemVersion: string, upstreamSystemVersion: string | null): UpdateStatus {
	if (!upstream || !isNewer(upstream.version, item.version)) return { available: null, after: [] };
	const after: string[] = [];
	if (upstream.mailflare && !satisfies(systemVersion, upstream.mailflare)) after.push(`Mailflare${upstreamSystemVersion ? ` ${upstreamSystemVersion}` : ""}`);
	for (const [id, range] of Object.entries(upstream.requires)) {
		const have = installed.find((candidate) => candidate.id === id);
		if (have && !satisfies(have.version, range)) after.push(`${have.name} ${range}`);
	}
	return { available: upstream.version, after };
}

/** A failed check keeps the last good answer: what could not be read now stays as it was. */
export function keepLastGood<T extends { systemVersion: string | null; items: UpstreamItem[] }>(fresh: T, previous: T | null, ids: string[]): T {
	if (!previous) return fresh;
	const read = new Set(fresh.items.map((item) => item.id));
	const kept = previous.items.filter((item) => !read.has(item.id) && ids.includes(item.id));
	return { ...fresh, systemVersion: fresh.systemVersion ?? previous.systemVersion, items: [...fresh.items, ...kept] };
}
