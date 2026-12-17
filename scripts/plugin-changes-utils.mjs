/**
 * Changes to `mailflare.config.json` made by an admin: plugins to set (add or change version) and plugins to remove.
 * One implementation for the Admin screen (which shows the file to copy by hand), the server (which sends the change to
 * the GitHub Action) and the Action itself (scripts/apply-plugin-changes.mjs), so all three agree. Pure.
 */
import { DEFAULT_PLUGINS, listEntry, PLUGIN_ORGANIZATION } from "./resolve-plugins-utils.mjs";

const MAX_CHANGES = 100;
const NAME = /^(?:[\w.-]+\/)?[a-z0-9][a-z0-9-]*$/;

/** `{ set: { "<name>": "1.2.3" }, remove: ["<name>"] }`, checked. Throws a readable error on anything else. */
export function parseChanges(text) {
	let data;
	try {
		data = JSON.parse(text);
	} catch {
		throw new Error("The changes are not valid JSON");
	}
	if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("The changes must be an object");
	const set = data.set ?? {};
	const remove = data.remove ?? [];
	if (!set || typeof set !== "object" || Array.isArray(set)) throw new Error("set must map a plugin name to its version");
	if (!Array.isArray(remove) || remove.some((name) => typeof name !== "string" || !NAME.test(name))) throw new Error("remove must be a list of plugin names");
	if (Object.keys(set).length + remove.length > MAX_CHANGES) throw new Error(`At most ${MAX_CHANGES} changes at once`);
	// listEntry checks the name and that the version is one exact version.
	const entries = Object.entries(set).map(([key, version]) => listEntry(key, version));
	const ids = new Set(entries.map((entry) => entry.id));
	if (ids.size !== entries.length) throw new Error("set names a plugin twice");
	for (const name of remove) if (ids.has(idOf(name))) throw new Error(`${idOf(name)} is both set and removed`);
	if (!entries.length && !remove.length) throw new Error("There is nothing to change");
	return { set: Object.fromEntries(entries.map((entry) => [entry.key, entry.version])), remove: [...new Set(remove)] };
}

/** The plugin id a list name stands for: `<id>`, or `<owner>/<name>` without the conventional prefix. */
export function idOf(key) {
	return listEntry(key, "0.0.0").id;
}

/**
 * The list to start from: the file's own `plugins`, or the starter set when it names none (an empty list builds the
 * starter set, so adding one plugin to it must not turn it into a list of one).
 */
function baseList(data) {
	const value = data.plugins;
	if (value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length) return { ...value };
	if (Array.isArray(value) && value.length) return Object.fromEntries(value.map((id) => [id, DEFAULT_PLUGINS[id] ?? null]).filter(([, version]) => version));
	return { ...DEFAULT_PLUGINS };
}

/**
 * Applies the changes to the text of `mailflare.config.json` (null: no file yet). Every other setting (`entry`) stays.
 * A set name replaces the entry of the same plugin even when it was listed under another name (a rename or another
 * owner). Returns the new text and the list.
 */
export function applyChanges(text, changes, organization = PLUGIN_ORGANIZATION) {
	let data = {};
	if (text) {
		try {
			data = JSON.parse(text);
		} catch {
			throw new Error("mailflare.config.json is not valid JSON; fix or delete it");
		}
		if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("mailflare.config.json must be a JSON object");
	}
	const plugins = baseList(data);
	const byId = new Map(Object.keys(plugins).map((key) => [listEntry(key, plugins[key], organization).id, key]));
	for (const name of changes.remove) {
		const key = byId.get(idOf(name));
		if (key) delete plugins[key];
	}
	for (const [key, version] of Object.entries(changes.set)) {
		const existing = byId.get(listEntry(key, version, organization).id);
		if (existing && existing !== key) delete plugins[existing];
		plugins[key] = version;
	}
	if (!Object.keys(plugins).length) throw new Error("A build needs at least one plugin; nothing was changed");
	const sorted = Object.fromEntries(Object.entries(plugins).sort(([a], [b]) => idOf(a).localeCompare(idOf(b))));
	const next = { ...data, plugins: sorted };
	return { text: `${JSON.stringify(next, null, "\t")}\n`, plugins: sorted };
}

/** The entries that differ between the old and the new list: what the Action must check can be downloaded. */
export function changedEntries(before, after, organization = PLUGIN_ORGANIZATION) {
	return Object.entries(after).flatMap(([key, version]) => {
		const entry = listEntry(key, version, organization);
		return before[key] === version ? [] : [entry];
	});
}
