import type { SetupCheckResult } from "@mailflare/plugin-sdk";
import type { CatalogPlugin, PluginSaveStatus } from "@/lib/plugins/list-types";
import type { UpdateStatus } from "./versions";
import type { ReleaseAssessment } from "@/lib/plugins/releases-utils";

export type CheckRow = {
	id: string;
	title: string;
	/** `system` or a plugin id. */
	owner: string;
	result: SetupCheckResult | null;
	run: () => Promise<SetupCheckResult>;
};

export type SystemItem = {
	id: string;
	name: string;
	kind: CatalogPlugin["kind"];
	version: string;
	/** The plugin's own short text (its manifest); the plugin list's text wins when it has one. */
	description: string;
	/** Image address of the plugin's icon, when it has one. */
	icon: string | null;
	/** Where it comes from: its repository (`owner/name`), or null when it ships inside Mailflare. */
	source: string | null;
	inBuild: boolean;
	enabled: boolean;
	status: SetupCheckResult["status"];
	checks: { id: string; title: string; status: SetupCheckResult["status"]; message: string; fix: string | null }[];
	compatibility: { ok: boolean; problems: string[] };
	update: UpdateStatus | null;
	/** Releases published in the plugin's own repository, each with whether it fits and the options. Empty for a plugin that ships inside Mailflare. */
	releases: { repository: string; checkedAt: string | null; error: string | null; olderAvailable: boolean; items: (ReleaseAssessment & { publishedAt: string | null })[] } | null;
	/** The plugin list has a newer release of it, or one under a new name (a rename). Null when nothing is newer or the list could not be read. */
	listUpdate: { id: string; name: string; version: string; renamed: boolean; /** Why it cannot be applied (an id fixed in Mailflare), or null. */ blocked: string | null } | null;
	/** Set when this build is older than the version that last ran the plugin's install step. */
	rollbackWarning: string | null;
};

/** A plugin named in the published plugin list that this installation does not have at all. Texts are cleaned when read. */
export type ListedPlugin = {
	id: string;
	/** Already in this build. */
	installed: boolean;
	name: string;
	kind: CatalogPlugin["kind"];
	description: string;
	/** Who made it, or null. */
	author: string | null;
	icon: string | null;
	repository: string;
	version: string;
	publishedAt: string | null;
	notes: string;
	oldNames: string[];
	/** Ids of the plugins it needs. */
	requires: string[];
};

export type SystemOverview = {
	/** Plugins in the published plugin list that are not in this installation's build. */
	listed: ListedPlugin[];
	/** When the plugin list was last read from GitHub; null when it never was. */
	listCheckedAt: string | null;
	/** The list shown is the last good copy: GitHub could not be reached. */
	listStale: boolean;
	/** The last change to the plugin list while its build is not live, else null. */
	save: PluginSaveStatus | null;
	systemVersion: string;
	system: SystemItem;
	items: SystemItem[];
	/** Null until someone asked for it. */
	updatesCheckedAt: string | null;
};
