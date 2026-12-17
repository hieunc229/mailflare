import { appAddressProblems, DEFAULT_PLUGINS, satisfies } from "../../../scripts/resolve-plugins-utils.mjs";
import type { CatalogPlugin, CoreAddress, PluginUsage } from "./list-types";
import { FIXED_ID_PLUGINS, listKey, removalBlocker } from "./list-utils";
import type { PluginIndexEntry } from "./plugin-index-types";
import { libraryMatch } from "./plugin-index-utils";
import { compareVersionStrings } from "./releases-utils";

/**
 * Admin changes to the plugin list (Admin → System): what the admin asked for, and the plan that judges the whole
 * set at once, so installing a plugin together with the one it needs works. Pure; `changes.ts` reads the installation
 * and sends the plan to the GitHub Action.
 */

export type ChangeAction = "install" | "update" | "remove";

export type ChangeRequest = {
	action: ChangeAction;
	/** The ids as the screen shows them: an installed plugin's id, or a listed plugin's id for an install. */
	ids: string[];
	/** For a removed app that has data: `true` keeps it (the default), `false` deletes it after the save succeeded. */
	keepData?: Record<string, boolean>;
};

export type PlannedPlugin = {
	id: string;
	name: string;
	version: string;
	/** The version in this build, for an update. */
	from: string | null;
	/** The id it replaces, for a rename. */
	renamedFrom: string | null;
	/** Set for a plugin added only because another one needs it. */
	neededBy: string | null;
};

export type ChangePlan = {
	action: ChangeAction;
	set: PlannedPlugin[];
	remove: { id: string; name: string; ownsData: boolean; keepData: boolean }[];
	/** Asked for but not applicable, each with the reason. */
	skipped: { id: string; name: string; reason: string }[];
	/** Why the change cannot be saved as it is; empty when it can. */
	problems: string[];
	/** The file change: `set` names the plugin the way the list does. */
	changes: { set: Record<string, string>; remove: string[] };
};

export type PlanInput = {
	request: ChangeRequest;
	/** Plugins of this build's catalog. */
	installed: CatalogPlugin[];
	/** The ids the build includes. */
	included: string[];
	/** The published plugin list. */
	listed: Map<string, PluginIndexEntry> | null;
	usage: Map<string, PluginUsage>;
	coreVersion: string;
	sdkVersion: string;
	core: { pages: CoreAddress[]; api: CoreAddress[] };
	organization: string;
};

type Candidate = { entry: PluginIndexEntry; from: string | null; renamedFrom: string | null; neededBy: string | null };

/** A listed plugin in the shape the removal and address rules read. */
function asCatalogPlugin(entry: PluginIndexEntry): CatalogPlugin {
	return {
		id: entry.id,
		name: entry.name,
		description: entry.description,
		version: entry.version,
		kind: entry.kind,
		legacy: false,
		mailflare: entry.mailflare,
		requires: Object.keys(entry.requires),
		requiresRanges: entry.requires,
		capabilities: [],
		repository: entry.repository,
		// A listed app is counted as one that stays in the menu: the list does not say.
		...(entry.app ? { app: { href: entry.app.href, pages: entry.app.pages, routes: entry.app.routes, menu: true } } : {}),
	};
}

/** The current id for an id that may be an old name, over the installed plugins and the list. */
function currentId(id: string, installed: CatalogPlugin[], listed: Map<string, PluginIndexEntry> | null): string {
	if (installed.some((plugin) => plugin.id === id) || listed?.has(id)) return id;
	return installed.find((plugin) => plugin.oldNames?.includes(id))?.id ?? [...(listed?.values() ?? [])].find((entry) => entry.oldNames.includes(id))?.id ?? id;
}

export function planChanges(input: PlanInput): ChangePlan {
	const { request, installed, included, listed, usage, coreVersion, sdkVersion, core, organization } = input;
	const plan: ChangePlan = { action: request.action, set: [], remove: [], skipped: [], problems: [], changes: { set: {}, remove: [] } };
	const built = installed.filter((plugin) => included.includes(plugin.id));
	const byId = new Map(built.map((plugin) => [plugin.id, plugin]));
	const nameOf = (id: string) => byId.get(id)?.name ?? listed?.get(id)?.name ?? id;
	const skip = (id: string, reason: string) => plan.skipped.push({ id, name: nameOf(id), reason });
	const candidates = new Map<string, Candidate>();
	const removing = new Set<string>();

	for (const id of [...new Set(request.ids)]) {
		const plugin = byId.get(id);
		if (request.action === "install") {
			const entry = listed?.get(id);
			if (plugin) skip(id, "Already installed");
			else if (!entry) skip(id, "It is not in the plugin list");
			else candidates.set(id, { entry, from: null, renamedFrom: null, neededBy: null });
		} else if (request.action === "update") {
			if (!plugin) {
				skip(id, "It is not installed");
				continue;
			}
			const match = libraryMatch(listed, plugin, organization);
			if (!match) skip(id, listed ? "The plugin list has nothing for it" : "The plugin list could not be read");
			else if (match.renamed && FIXED_ID_PLUGINS.includes(id)) skip(id, `Changing the id of ${plugin.name} is not supported; its id is written into Mailflare itself`);
			else if (!match.renamed && compareVersionStrings(match.entry.version, plugin.version) <= 0) skip(id, "Already the newest version");
			else if (match.renamed && byId.has(match.entry.id)) skip(id, `${match.entry.name} is already installed`);
			else candidates.set(match.entry.id, { entry: match.entry, from: plugin.version, renamedFrom: match.renamed ? id : null, neededBy: null });
		} else if (!plugin) skip(id, "It is not installed");
		else removing.add(id);
	}

	// An id as it is now: an old name becomes the new id, also when the plugin that carries it is being renamed here.
	const resolve = (id: string): string => {
		const now = currentId(id, installed, listed);
		return [...candidates.values()].find((candidate) => candidate.renamedFrom === now)?.entry.id ?? now;
	};
	// A built plugin that the list now knows under this id (its `oldNames` names the built id): the same plugin, renamed.
	const renamedBuilt = (id: string) => built.find((plugin) => !removing.has(plugin.id) && !candidates.has(plugin.id) && (() => { const match = libraryMatch(listed, plugin, organization); return !!match?.renamed && match.entry.id === id; })());

	// What the plugins being set need and the build does not have: added too when the list has it. A needed plugin that
	// the build has under an old id is renamed, not installed a second time.
	for (let again = true; again;) {
		again = false;
		for (const candidate of [...candidates.values()]) {
			for (const needed of Object.keys(candidate.entry.requires)) {
				const id = resolve(needed);
				if ((byId.has(id) && !removing.has(id)) || candidates.has(id)) continue;
				const entry = listed?.get(id);
				const old = renamedBuilt(id);
				if (entry && old) {
					if (FIXED_ID_PLUGINS.includes(old.id)) plan.problems.push(`${candidate.entry.name} needs ${entry.name}, which is ${old.name} under a new id; changing the id of ${old.name} is not supported`);
					else {
						candidates.set(id, { entry, from: old.version, renamedFrom: old.id, neededBy: candidate.entry.name });
						again = true;
					}
				} else if (entry) {
					candidates.set(id, { entry, from: null, renamedFrom: null, neededBy: candidate.entry.name });
					again = true;
				} else plan.problems.push(`${candidate.entry.name} needs ${needed}, which is not in the plugin list`);
			}
		}
	}

	const replaced = new Set([...candidates.values()].flatMap((candidate) => (candidate.renamedFrom ? [candidate.renamedFrom] : [])));
	const finalPlugins = new Map<string, CatalogPlugin>();
	for (const plugin of built) if (!removing.has(plugin.id) && !replaced.has(plugin.id)) finalPlugins.set(plugin.id, plugin);
	for (const candidate of candidates.values()) finalPlugins.set(candidate.entry.id, asCatalogPlugin(candidate.entry));
	const finalIds = [...finalPlugins.keys()];

	for (const candidate of candidates.values()) {
		const { entry } = candidate;
		if (entry.mailflare && !satisfies(coreVersion, entry.mailflare)) plan.problems.push(`${entry.name} needs Mailflare ${entry.mailflare}; this is ${coreVersion}. Update Mailflare first`);
		if (entry.sdk && !satisfies(sdkVersion, entry.sdk)) plan.problems.push(`${entry.name} needs plugin SDK ${entry.sdk}; this is ${sdkVersion}. Update Mailflare first`);
		if (entry.app) {
			const others = [...finalPlugins.values()].filter((other) => other.id !== entry.id && other.app).map((other) => ({ id: other.id, name: other.name, app: other.app }));
			plan.problems.push(...(appAddressProblems({ id: entry.id, name: entry.name, app: entry.app }, others, core) as string[]));
		}
	}
	// Every plugin that is changed, or whose dependency is, must still fit what it needs.
	const changedIds = new Set(candidates.keys());
	for (const plugin of finalPlugins.values()) {
		const ranges = plugin.requiresRanges ?? Object.fromEntries(plugin.requires.map((id) => [id, "*"]));
		for (const [needed, range] of Object.entries(ranges)) {
			const id = resolve(needed);
			if (!changedIds.has(plugin.id) && !changedIds.has(id)) continue;
			const other = finalPlugins.get(id);
			if (!other) plan.problems.push(`${plugin.name} needs ${nameOf(id)}, which would not be installed`);
			else if (!satisfies(other.version, range)) plan.problems.push(`${plugin.name} needs ${other.name} ${range}; this would be ${other.version}`);
		}
	}
	const known = [...installed, ...[...candidates.values()].map((candidate) => asCatalogPlugin(candidate.entry))];
	for (const id of removing) {
		const plugin = byId.get(id) as CatalogPlugin;
		// An app's data is no reason to refuse: the admin chooses to keep it or delete it. Connectors in use still block.
		const blocker = removalBlocker(id, known, plugin.kind === "app" ? new Map(usage).set(id, { used: false, reason: null }) : usage, finalIds);
		if (blocker) {
			plan.problems.push(blocker);
			continue;
		}
		const ownsData = !!plugin.tables?.length;
		// Outside the starter set nothing would know the app's tables once it is out of the build (backups, "Remove data").
		if (ownsData && !(id in DEFAULT_PLUGINS) && request.keepData?.[id] !== false) {
			// Still listed, so the screen can offer to delete the data; the problem keeps it from being saved as it is.
			plan.remove.push({ id, name: plugin.name, ownsData, keepData: true });
			plan.problems.push(`${plugin.name} keeps data and is not part of the starter set, so Mailflare could not find that data after it is removed. Choose to delete its data with it, or keep it installed`);
			continue;
		}
		plan.remove.push({ id, name: plugin.name, ownsData, keepData: request.keepData?.[id] !== false });
		plan.changes.remove.push(id);
	}
	for (const candidate of candidates.values()) {
		const { entry } = candidate;
		plan.set.push({ id: entry.id, name: entry.name, version: entry.version, from: candidate.from, renamedFrom: candidate.renamedFrom, neededBy: candidate.neededBy });
		plan.changes.set[listKey({ id: entry.id, repository: entry.repository }, organization)] = entry.version;
		// A renamed plugin's old entry leaves the list in the same save.
		if (candidate.renamedFrom) plan.changes.remove.push(candidate.renamedFrom);
	}
	plan.problems = [...new Set(plan.problems)];
	return plan;
}

/** Whether the plan has something to save and nothing in the way. */
export const canSave = (plan: ChangePlan) => plan.problems.length === 0 && (plan.set.length > 0 || plan.remove.length > 0);
