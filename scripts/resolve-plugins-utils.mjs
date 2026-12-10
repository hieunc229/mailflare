/** Pure rules for choosing which plugins a build includes (implementations/PLUGINS.md §4 and §10). */

export const PRESETS = ["minimal", "full", "legacy"];

function parseVersion(version) {
	const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
	if (!match) throw new Error(`Invalid version "${version}"`);
	return match.slice(1).map(Number);
}

function compare(a, b) {
	const left = parseVersion(a);
	const right = parseVersion(b);
	for (let i = 0; i < 3; i += 1) if (left[i] !== right[i]) return left[i] - right[i];
	return 0;
}

/** `^1.2.3` is ">=1.2.3 <2.0.0", `^0.6.0` is ">=0.6.0 <0.7.0", `~1.2.3` is ">=1.2.3 <1.3.0". */
function expandRange(part) {
	const match = /^([\^~])(\d+)\.(\d+)\.(\d+)$/.exec(part);
	if (!match) return [part];
	const [, sign, major, minor, patch] = match;
	const floor = `>=${major}.${minor}.${patch}`;
	const [x, y, z] = [Number(major), Number(minor), Number(patch)];
	if (sign === "~") return [floor, `<${x}.${y + 1}.0`];
	if (x > 0) return [floor, `<${x + 1}.0.0`];
	return [floor, y > 0 ? `<0.${y + 1}.0` : `<0.0.${z + 1}`];
}

/** Space-separated comparators, all of which must hold: ">=0.5.0 <1.0.0", "^1.2.0", "~1.2.0". A missing range is compatible. */
export function satisfies(version, range) {
	if (!range || range === "*") return true;
	return range.trim().split(/\s+/).flatMap(expandRange).every((part) => {
		const match = /^(>=|<=|>|<|=)?(\d+\.\d+\.\d+)$/.exec(part);
		if (!match) throw new Error(`Unsupported version range "${range}"`);
		const [, operator = "=", wanted] = match;
		const result = compare(version, wanted);
		return { ">=": result >= 0, "<=": result <= 0, ">": result > 0, "<": result < 0, "=": result === 0 }[operator];
	});
}

const stringList = (value, what) => {
	if (value === undefined) return [];
	if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) throw new Error(`${what} must be a list of plugin ids`);
	return value;
};

/**
 * `mailflare.plugins.json`: `include` is the admin's own list; `app` is written by the running app and says
 * which plugins it wants and which it knew about when it decided.
 */
export function parseListFile(text) {
	const data = JSON.parse(text);
	if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("The plugin list must be a JSON object");
	const app = data.app === undefined ? null : { known: stringList(data.app.known, "app.known"), plugins: stringList(data.app.plugins, "app.plugins") };
	return { include: stringList(data.include, "include"), app, plugins: parsePinnedPlugins(data.plugins) };
}

/** `plugins`: a plugin kept in its own repository, pinned to an exact release: `{ "<id>": { "repo": "owner/name", "version": "1.2.3" } }`. */
export function parsePinnedPlugins(value) {
	if (value === undefined) return {};
	if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("plugins must map a plugin id to its repository and version");
	const result = {};
	for (const [id, pin] of Object.entries(value)) {
		if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error(`plugins: "${id}" is not a plugin id`);
		if (!pin || typeof pin !== "object" || typeof pin.repo !== "string" || typeof pin.version !== "string") throw new Error(`plugins.${id} needs a repo and a version`);
		if (!/^[\w.-]+\/[\w.-]+$/.test(pin.repo)) throw new Error(`plugins.${id}.repo must be owner/repository`);
		if (!/^\d+\.\d+\.\d+(?:-[\w.]+)?$/.test(pin.version)) throw new Error(`plugins.${id}.version must be one exact version such as 1.2.3`);
		result[id] = { repo: pin.repo, version: pin.version };
	}
	return result;
}

/**
 * `requires` and `uses` in a manifest: a list of ids (the first shape) or a map from id to version range.
 * Returns a map; a plain id has no range, which counts as compatible.
 */
export function dependencyMap(value, what = "dependencies") {
	if (value === undefined || value === null) return {};
	if (Array.isArray(value)) {
		if (value.some((item) => typeof item !== "string")) throw new Error(`${what} must be a list of plugin ids`);
		return Object.fromEntries(value.map((id) => [id, "*"]));
	}
	if (typeof value !== "object" || Object.values(value).some((range) => typeof range !== "string")) throw new Error(`${what} must be a list of ids or a map from id to version range`);
	return { ...value };
}

/** Paths and routes that belong to the system; no app may claim them. */
export const RESERVED_ROUTES = ["auth", "admin", "plugins", "setup", "devices", "api-keys", "mobile", "internal", "queues", "domains", "accounts", "settings"];

/** Every app names its entry address, label, icon and the routes it owns; two apps never claim the same one. */
export function validateApps(catalog) {
	const apps = catalog.filter((plugin) => plugin.kind === "app" && plugin.app);
	const owners = new Map();
	const claim = (kind, value, id) => {
		const clash = owners.get(`${kind}:${value}`);
		if (clash && clash !== id) throw new Error(`Apps ${clash} and ${id} both claim the ${kind} "${value}"`);
		owners.set(`${kind}:${value}`, id);
	};
	for (const plugin of apps) {
		const { app, id } = plugin;
		if (typeof app.href !== "string" || !app.href.startsWith("/")) throw new Error(`App ${id}: href must be an address starting with "/"`);
		if (typeof app.labelKey !== "string" || typeof app.icon !== "string" || typeof app.order !== "number") throw new Error(`App ${id}: labelKey, icon and order are required`);
		claim("page", app.href, id);
		for (const page of app.pages ?? []) {
			if (!page.startsWith("/")) throw new Error(`App ${id}: page "${page}" must start with "/"`);
			claim("page", page, id);
		}
		for (const route of app.routes ?? []) {
			if (RESERVED_ROUTES.includes(route.split("/")[0])) throw new Error(`App ${id} claims the system route "${route}"`);
			claim("route", route, id);
		}
	}
}

/** Names of the tables the schema file defines. */
export function schemaTableNames(source) {
	return [...source.matchAll(/(?:sqliteTable|table)\(\s*"([a-z0-9_]+)"/g)].map((match) => match[1]);
}

/**
 * Tables an app owns (`mailflare.tables`): only apps own tables, a table has one owner, and each one is in the
 * schema. Whatever no app claims stays core's.
 */
export function validateOwnedTables(catalog, schemaTables) {
	const known = new Set(schemaTables);
	const owners = new Map();
	for (const plugin of catalog) {
		if (plugin.tables === undefined) continue;
		if (plugin.kind !== "app") throw new Error(`Plugin ${plugin.id} lists tables, but only an app can own tables`);
		if (!Array.isArray(plugin.tables) || plugin.tables.some((table) => typeof table !== "string")) throw new Error(`App ${plugin.id}: tables must be a list of table names`);
		for (const file of plugin.files ?? []) if (!plugin.tables.includes(file.table) || typeof file.column !== "string") throw new Error(`App ${plugin.id}: files must name a column of one of its own tables`);
		for (const table of plugin.tables) {
			if (!known.has(table)) throw new Error(`App ${plugin.id} owns the table "${table}", which is not in the schema`);
			const clash = owners.get(table);
			if (clash && clash !== plugin.id) throw new Error(`Apps ${clash} and ${plugin.id} both own the table "${table}"`);
			owners.set(table, plugin.id);
		}
	}
	return owners;
}

/** Plugins ordered so each comes after the ones it requires or uses (those that are in the list). */
export function orderByDependencies(plugins) {
	const byId = new Map(plugins.map((plugin) => [plugin.id, plugin]));
	const done = new Set();
	const ordered = [];
	const visit = (plugin, path) => {
		if (done.has(plugin.id) || path.includes(plugin.id)) return;
		for (const needed of [...Object.keys(dependencyMap(plugin.requires)), ...Object.keys(dependencyMap(plugin.uses))]) if (byId.has(needed)) visit(byId.get(needed), [...path, plugin.id]);
		done.add(plugin.id);
		ordered.push(plugin);
	};
	for (const plugin of plugins) visit(plugin, []);
	return ordered;
}

/**
 * Structural rules of the catalog, independent of what a build selects (implementations/APP-PLUGINS.md):
 * an app never requires a plugin, hard dependencies have no cycle, and a dependency must exist.
 */
export function validateCatalog(catalog) {
	const byId = new Map(catalog.map((plugin) => [plugin.id, plugin]));
	for (const plugin of catalog) {
		for (const needed of Object.keys(dependencyMap(plugin.requires, `${plugin.id} requires`))) {
			const target = byId.get(needed);
			if (!target) throw new Error(`Plugin ${plugin.id} requires ${needed}, which is not a known plugin`);
			if (plugin.kind === "app" && target.kind !== "app") throw new Error(`App ${plugin.id} requires the plugin ${needed}; an app may only require other apps`);
		}
	}
	validateApps(catalog);
	const state = new Map();
	const visit = (id, path) => {
		if (state.get(id) === "done") return;
		if (state.get(id) === "open") throw new Error(`Plugins require each other in a cycle: ${[...path.slice(path.indexOf(id)), id].join(" -> ")}`);
		state.set(id, "open");
		for (const needed of Object.keys(dependencyMap(byId.get(id).requires))) visit(needed, [...path, id]);
		state.set(id, "done");
	};
	for (const plugin of catalog) visit(plugin.id, []);
}

function hasSendingProvider(catalog, selected) {
	return catalog.some((plugin) => plugin.sends && selected.has(plugin.id));
}

/**
 * The ids to build, in catalog order, plus warnings. `catalog` is `[{ id, kind, legacy, required, requires, uses, mailflare, version }]`.
 *
 * - No readable list means every plugin (`full`): the build cannot tell what the admin chose, and the runtime
 *   check shows only what is on, so nothing the admin installed disappears and nothing removed comes back.
 * - A former core feature the app has not checked yet is kept.
 * - `required` are the ids the build environment cannot do without, whatever else says.
 */
export function selectPlugins({ catalog, list, preset, coreVersion, required = [] }) {
	if (preset && !PRESETS.includes(preset)) throw new Error(`Unknown plugin preset "${preset}" (use ${PRESETS.join(", ")})`);
	validateCatalog(catalog);
	const byId = new Map(catalog.map((plugin) => [plugin.id, plugin]));
	const warnings = [];
	const selected = new Set([...required, ...catalog.filter((plugin) => plugin.required).map((plugin) => plugin.id)]);
	for (const id of list?.include ?? []) {
		if (!byId.has(id)) throw new Error(`The plugin list includes "${id}", which is not a known plugin`);
		selected.add(id);
	}
	const legacy = catalog.filter((plugin) => plugin.legacy);
	if (preset === "full" || (!preset && !list?.app)) for (const plugin of catalog) selected.add(plugin.id);
	else if (preset === "legacy") for (const plugin of legacy) selected.add(plugin.id);
	else if (!preset) {
		for (const id of list.app.plugins) {
			// A list written by another release may name a plugin this one does not have: that must not break the build.
			if (byId.has(id)) selected.add(id);
			else warnings.push(`Ignoring unknown plugin "${id}" from the app's list`);
		}
		for (const plugin of legacy) if (!list.app.known.includes(plugin.id)) selected.add(plugin.id);
	}
	for (const id of selected) {
		const plugin = byId.get(id);
		if (plugin.mailflare && !satisfies(coreVersion, plugin.mailflare)) throw new Error(`Plugin ${id} supports Mailflare ${plugin.mailflare}, not ${coreVersion}`);
		for (const [needed, range] of Object.entries(dependencyMap(plugin.requires, `${id} requires`))) {
			if (!selected.has(needed)) throw new Error(`Plugin ${id} requires ${needed}, which is not in this build`);
			const have = byId.get(needed).version;
			if (have && !satisfies(have, range)) throw new Error(`Plugin ${id} needs ${needed} ${range}; this build has ${have}`);
		}
		for (const [wanted, range] of Object.entries(dependencyMap(plugin.uses, `${id} uses`))) {
			const have = byId.get(wanted)?.version;
			if (selected.has(wanted) && have && !satisfies(have, range)) warnings.push(`${id} works better with ${wanted} ${range}; this build has ${have}, so that link is off`);
		}
	}
	if (preset === "minimal") {
		// The smallest build still has one app and a way to send system mail.
		const apps = catalog.filter((plugin) => plugin.kind === "app").sort((a, b) => (a.app?.order ?? 999) - (b.app?.order ?? 999));
		if (apps.length && ![...selected].some((id) => byId.get(id).kind === "app")) selected.add(apps[0].id);
		if (!hasSendingProvider(catalog, selected)) for (const plugin of catalog) if (plugin.sends) selected.add(plugin.id);
	}
	if (catalog.some((plugin) => plugin.kind === "app") && ![...selected].some((id) => byId.get(id).kind === "app")) throw new Error("A build needs at least one app");
	// A provider is not an app: system mail (password resets, invitations) needs one even with no Email app.
	if (catalog.some((plugin) => plugin.sends) && !hasSendingProvider(catalog, selected)) throw new Error("A build needs at least one mail provider that can send (email-cloudflare, email-resend, email-ses or email-smtp)");
	return { ids: catalog.map((plugin) => plugin.id).filter((id) => selected.has(id)), warnings };
}

const PATCHED_GLOBALS = /\b(?:globalThis|self|window|global)\s*(?:\.\s*(?:fetch|crypto|Response|Request)|\[\s*["'](?:fetch|crypto|Response|Request)["']\s*\])\s*=(?!=)|\b(?:Response|Request|Crypto|SubtleCrypto)\.prototype\.\w+\s*=(?!=)|Object\.(?:defineProperty|assign)\(\s*(?:globalThis|global|self|window)\b/;

/** Why a plugin may not make this import, or null when it may. `inside` says the target stays in the package. */
export function importViolation(specifier, { dependencies, inside, app = false, coreDependencies = [], isolated = false, own = null }) {
	if (specifier.startsWith(".") || specifier.startsWith("/")) return inside ? null : "reaches outside the plugin package";
	if (specifier === "@mailflare/plugin-sdk" || specifier === "@mailflare/plugin-sdk/ui" || specifier === "@mailflare/plugin-sdk/mail" || specifier === "@mailflare/plugin-sdk/platform" || specifier === "@mailflare/plugin-sdk/video" || specifier === "@mailflare/plugin-sdk/aws") return null;
	// Apps never import each other: a link between apps is a service or a register entry. The package's own name is fine.
	if (app && /^@mailflare\/plugin-app-/.test(specifier) && specifier.split("/").slice(0, 2).join("/") !== own) return "imports another app; use a service or a register entry";
	// An app that is moved out of core (`isolated`) uses the plugin SDK only; the others still run on the system layer.
	if (specifier.startsWith("@/")) return app && !isolated ? null : isolated ? "imports core code; an isolated app uses the plugin SDK only" : "imports core code; use the plugin SDK";
	if (specifier.startsWith("cloudflare:")) return "reaches platform bindings directly";
	const parts = specifier.split("/");
	const name = specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
	return dependencies.includes(name) || (app && (coreDependencies.includes(name) || name === "next" || name === "react" || name === "react-dom")) ? null : `imports "${name}", which is not one of its dependencies`;
}

export function patchesGlobals(source) {
	return PATCHED_GLOBALS.test(source);
}

/**
 * The database driver the build environment names, if any: MAILFLARE_DB_DRIVER, else what the runtime
 * variables say. `resolve` is `resolveDatabaseConfig` of src/db/dialect.ts.
 */
export function buildDatabaseDriver(env, resolve) {
	const named = env.MAILFLARE_DB_DRIVER?.trim();
	const url = env.DATABASE_URL?.trim() || env.TURSO_DATABASE_URL?.trim();
	try {
		if (named) return resolve({ DATABASE_DRIVER: named, DATABASE_URL: url || "unset:" }).driver;
		if (url) return resolve({ DATABASE_URL: url, DATABASE_DRIVER: env.DATABASE_DRIVER }).driver;
		// A driver without a URL is the Hyperdrive case.
		if (env.DATABASE_DRIVER?.trim()) return resolve({ DATABASE_DRIVER: env.DATABASE_DRIVER, DATABASE_URL: "unset:" }).driver;
	} catch (error) {
		if (named) throw error;
	}
	return null;
}

/**
 * The storage connector the build cannot do without: `storage-r2` for a Worker build, unless B2 or S3 is named
 * at build time (their secrets are usually only set at runtime, so MAILFLARE_STORAGE says so). The self-hosted
 * and Vercel builds bring their own bucket and need no connector.
 */
export function storageRequired(env) {
	if (env.MAILFLARE_RUNTIME === "node" || env.MAILFLARE_RUNTIME === "vercel" || env.VERCEL) return null;
	const named = env.MAILFLARE_STORAGE?.trim().toLowerCase();
	if (named === "b2" || named === "s3") return null;
	if (env.B2_BUCKET || env.S3_BUCKET) return null;
	return "storage-r2";
}

/** A pinned plugin must be present, at exactly the pinned version (the fetch step puts it there). */
export function validatePins(catalog, pins) {
	for (const [id, pin] of Object.entries(pins ?? {})) {
		const found = catalog.find((plugin) => plugin.id === id);
		if (!found) throw new Error(`mailflare.plugins.json pins ${id} (${pin.repo} ${pin.version}), but it was not fetched; run "node scripts/fetch-plugins.mjs"`);
		if (found.version !== pin.version) throw new Error(`mailflare.plugins.json pins ${id} at ${pin.version}, but the fetched package is ${found.version}`);
	}
}

/** Every plugin that states an SDK range (`mailflare.sdk`) must fit the SDK of this build. */
export function validateSdkRanges(catalog, sdkVersion) {
	for (const plugin of catalog) if (plugin.sdk && !satisfies(sdkVersion, plugin.sdk)) throw new Error(`Plugin ${plugin.id} needs plugin SDK ${plugin.sdk}; this build has ${sdkVersion}`);
}
