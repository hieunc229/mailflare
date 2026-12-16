import { appAddressProblems, satisfies } from "../../../scripts/resolve-plugins-utils.mjs";
import type { CatalogPlugin, CoreAddress, PluginCatalog } from "./list-types";

/**
 * Plugin releases (Admin → System): what a release is, whether it fits this installation and, for each case, the
 * options the admin gets. Pure; `releases.ts` reads releases from the repositories and writes the list file.
 */

export type PluginRelease = {
	version: string;
	tag: string;
	notes: string;
	publishedAt: string | null;
	/** Ranges the release states in its manifest. */
	mailflare: string | null;
	sdk: string | null;
	requires: Record<string, string>;
	/** The addresses an app release claims (`mailflare.app` of its manifest), so a clash is found before it is chosen. */
	app?: { href?: string; pages?: string[]; routes?: string[] } | null;
	/** Names of the migration files the release ships (sorted), to tell what an older release does not know. */
	migrations: string[];
};

export type ReleaseOptionId = "upgrade" | "downgrade" | "update-core-first" | "update-dependency-first" | "stay" | "downgrade-anyway" | "restore-backup" | "cancel";
export type ReleaseOption = { id: ReleaseOptionId; label: string; recommended?: boolean };
export type ReleaseAssessment = {
	version: string;
	direction: "upgrade" | "downgrade" | "same";
	fits: boolean;
	problems: string[];
	/** Shown when going back would leave newer data the older release does not know. */
	warning: string | null;
	notes: string;
	options: ReleaseOption[];
};

const parts = (version: string) => version.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
export function compareVersionStrings(a: string, b: string): number {
	const [left, right] = [parts(a), parts(b)];
	for (let index = 0; index < 3; index += 1) if ((left[index] ?? 0) !== (right[index] ?? 0)) return (left[index] ?? 0) - (right[index] ?? 0);
	return 0;
}
export const isNewerVersion = (candidate: string, current: string) => compareVersionStrings(candidate, current) > 0;

/** Tag `v1.2.3` or `1.2.3` to its version, or null for any other tag. */
export function versionOfTag(tag: string): string | null {
	const match = /^v?(\d+\.\d+\.\d+(?:-[\w.]+)?)$/.exec(tag.trim());
	return match ? match[1] : null;
}

type Installed = Pick<CatalogPlugin, "id" | "name" | "version">;

/** The apps in the build and what Mailflare serves itself: what an app release has to fit next to. */
export type TakenAddresses = { others: Pick<CatalogPlugin, "id" | "name" | "app">[]; core: { pages: CoreAddress[]; api: CoreAddress[] } };

export function takenAddresses(catalog: Pick<PluginCatalog, "available" | "included" | "coreAddresses">): TakenAddresses {
	const built = new Set(catalog.included);
	return { others: catalog.available.filter((plugin) => plugin.app && built.has(plugin.id)), core: catalog.coreAddresses ?? { pages: [], api: [] } };
}

/**
 * What stops an app from taking the addresses it names: Mailflare's own pages and routes, and the apps in the build.
 * First in, first served: the app that is already there keeps the address. Empty for anything that is not an app.
 */
export function addressProblems(plugin: Pick<CatalogPlugin, "id" | "name"> & { app?: { href?: string; pages?: string[]; routes?: string[] } | null }, taken: TakenAddresses): string[] {
	if (!plugin.app?.href) return [];
	return appAddressProblems({ id: plugin.id, name: plugin.name, app: plugin.app }, taken.others, taken.core);
}

/** Whether a release can be chosen now, what to do if not, and (for a downgrade) what it would leave behind. */
export function assessRelease(input: { release: PluginRelease; installed: Installed; appliedMigration: string | null; all: Installed[]; coreVersion: string; sdkVersion: string; taken?: TakenAddresses }): ReleaseAssessment {
	const { release, installed, appliedMigration, all, coreVersion, sdkVersion, taken } = input;
	const problems: string[] = [];
	let core = false;
	let dependency = false;
	if (release.mailflare && !satisfies(coreVersion, release.mailflare)) {
		problems.push(`Needs Mailflare ${release.mailflare}; this is ${coreVersion}`);
		core = true;
	}
	if (release.sdk && !satisfies(sdkVersion, release.sdk)) {
		problems.push(`Needs plugin SDK ${release.sdk}; this is ${sdkVersion}`);
		core = true;
	}
	for (const [id, range] of Object.entries(release.requires)) {
		const other = all.find((candidate) => candidate.id === id);
		if (!other) problems.push(`Needs ${id}, which is not installed`);
		else if (!satisfies(other.version, range)) problems.push(`Needs ${other.name} ${range}; this is ${other.version}`);
		else continue;
		dependency = true;
	}
	// An address is not something another release fixes, so there is only "cancel" for it.
	if (taken) problems.push(...addressProblems({ id: installed.id, name: installed.name, app: release.app }, taken));
	const comparison = compareVersionStrings(release.version, installed.version);
	const direction = comparison > 0 ? "upgrade" : comparison < 0 ? "downgrade" : "same";
	const base = { version: release.version, direction, fits: problems.length === 0, problems, notes: release.notes } as const;
	if (problems.length) {
		return { ...base, warning: null, options: [
			...(core ? [{ id: "update-core-first" as const, label: "Update Mailflare first, then choose this release", recommended: true }] : []),
			...(dependency ? [{ id: "update-dependency-first" as const, label: "Update the plugin it depends on first, then choose this release", recommended: !core }] : []),
			{ id: "cancel", label: "Cancel" },
		] };
	}
	if (direction === "downgrade") {
		const newest = release.migrations.length ? [...release.migrations].sort().at(-1) ?? null : null;
		const unknown = appliedMigration !== null && newest !== null && appliedMigration > newest;
		if (unknown) {
			return { ...base, warning: `${installed.name} ${installed.version} applied migration ${appliedMigration}; ${release.version} does not know it. The newer columns stay in the database and are ignored. There are no undo migrations.`, options: [
				{ id: "stay", label: `Stay on ${installed.version}`, recommended: true },
				{ id: "downgrade-anyway", label: `Go back to ${release.version} anyway` },
				{ id: "restore-backup", label: `Restore a backup made on ${release.version} instead` },
				{ id: "cancel", label: "Cancel" },
			] };
		}
		return { ...base, warning: null, options: [{ id: "downgrade", label: `Go back to ${release.version}`, recommended: true }, { id: "cancel", label: "Cancel" }] };
	}
	return { ...base, warning: null, options: direction === "upgrade" ? [{ id: "upgrade", label: `Upgrade to ${release.version}`, recommended: true }, { id: "cancel", label: "Cancel" }] : [{ id: "cancel", label: "Already installed" }] };
}

/** Options that let the change go ahead. `stay`, `restore-backup`, `cancel` and the "first" options do not change anything. */
export const GOES_AHEAD: ReleaseOptionId[] = ["upgrade", "downgrade", "downgrade-anyway"];

/** Warning for a plugin whose install step last ran in a newer version than the running build. */
export function rollbackWarning(plugin: Installed, installedVersion: string | null | undefined): string | null {
	return installedVersion && isNewerVersion(installedVersion, plugin.version) ? `${plugin.name} last ran its install step at ${installedVersion}, but this build has ${plugin.version}. The install step will not run again; its data may be newer than this version.` : null;
}

