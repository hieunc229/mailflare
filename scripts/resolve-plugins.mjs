#!/usr/bin/env node
/**
 * Chooses the plugins of this build and writes `src/plugins/generated*` with static imports, so a plugin that
 * is not listed never reaches the bundle. Runs before every dev server, build and test (`db:bundle`).
 *
 * Inputs: packages/* with a "mailflare" field in package.json, `mailflare.config.json`, and the optional
 * MAILFLARE_PLUGINS_PRESET (minimal, full, legacy).
 */
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { build, transform } from "esbuild";
import { buildDatabaseDriver, dependencyMap, importViolation, oldNameMap, orderByDependencies, parseListFile, patchesGlobals, PLUGIN_ORGANIZATION, renameDependencies, requiredPluginProblems, scanCorePaths, schemaTableNames, selectPlugins, storageRequired, validateAppPaths, validateListVersions, validateOwnedTables, validateSdkRanges } from "./resolve-plugins-utils.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const packagesDir = join(root, "packages");
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

function readCatalog() {
	const seen = new Map();
	return [packagesDir]
		.filter((base) => existsSync(base))
		.flatMap((base) => readdirSync(base).sort().map((directory) => ({ base, directory })))
		.flatMap(({ base, directory }) => {
			const manifest = join(base, directory, "package.json");
			if (!existsSync(manifest)) return [];
			const pkg = readJson(manifest);
			if (!pkg.mailflare) return [];
			if (seen.has(pkg.mailflare.id)) throw new Error(`Plugin ${pkg.mailflare.id} is in both ${seen.get(pkg.mailflare.id)} and ${relative(root, join(base, directory))}; take it out of mailflare.config.json or remove the built-in copy`);
			seen.set(pkg.mailflare.id, relative(root, join(base, directory)));
			return [{ ...pkg.mailflare, ...(pkg.mailflare.app ? { app: { order: 100, ...pkg.mailflare.app } } : {}), package: pkg.name, version: pkg.version, directory: join(base, directory), dependencies: Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies }), ui: !!pkg.exports?.["./ui"], databaseDriver: !!pkg.exports?.["./driver"], mailConnector: !!pkg.exports?.["./mail"], platformConnector: !!pkg.exports?.["./platform"], videoProvider: !!pkg.exports?.["./video"], appRoutes: !!pkg.exports?.["./routes"], appPages: !!pkg.exports?.["./pages"] }];
		});
}

/**
 * The address of each app's icon: `mailflare.app.icon` of its package.json, an https address or an image in the
 * package (`icon.png` when not given). Package images are copied to public/app-icons so the browser can load them.
 */
function publishAppIcons(catalog) {
	const output = join(root, "public", "app-icons");
	rmSync(output, { recursive: true, force: true });
	mkdirSync(output, { recursive: true });
	for (const plugin of catalog.filter((candidate) => candidate.app)) {
		const source = plugin.app.icon ?? "icon.png";
		if (source.startsWith("https://")) continue;
		const file = join(plugin.directory, source);
		let url = "/icon-96.png";
		if (!relative(plugin.directory, file).startsWith("..") && existsSync(file)) {
			url = `/app-icons/${plugin.id}${extname(file)}`;
			copyFileSync(file, join(root, "public", url));
		} else if (plugin.app.menu || plugin.app.icon) console.warn(`App ${plugin.id} has no icon at "${source}"; it shows the default one`);
		plugin.app = { ...plugin.app, icon: url };
	}
}

/** Fails the build when a plugin imports anything but the SDK and its own dependencies, or patches a global. */
async function guardImports(plugin) {
	const violations = [];
	const entries = [join(plugin.directory, "src", "index.ts"), ...(plugin.ui ? [join(plugin.directory, "src", "ui.tsx")] : []), ...(plugin.databaseDriver ? [join(plugin.directory, "src", "driver.ts")] : []), ...(plugin.mailConnector ? [join(plugin.directory, "src", "mail.ts")] : []), ...(plugin.platformConnector ? [join(plugin.directory, "src", "platform.ts")] : []), ...(plugin.videoProvider ? [join(plugin.directory, "src", "video.ts")] : []), ...(plugin.appRoutes ? [join(plugin.directory, "src", "routes.ts")] : []), ...(plugin.appPages ? [join(plugin.directory, "src", "pages.tsx")] : [])];
	const coreDependencies = plugin.kind === "app" ? Object.keys(readJson(join(root, "package.json")).dependencies ?? {}) : [];
	await build({
		entryPoints: entries,
		bundle: true,
		write: false,
		outdir: join(plugin.directory, ".guard"),
		logLevel: "silent",
		jsx: "automatic",
		// The plugin's own tsconfig must not map paths into core.
		tsconfigRaw: "{}",
		plugins: [{
			name: "import-guard",
			setup(builder) {
				builder.onResolve({ filter: /.*/ }, (args) => {
					if (args.kind === "entry-point") return null;
					if (args.path === "react/jsx-runtime") return { external: true };
					const local = args.path.startsWith(".") || args.path.startsWith("/");
					const inside = local && !relative(plugin.directory, resolve(args.resolveDir, args.path)).split(sep).includes("..");
					const reason = importViolation(args.path, { dependencies: plugin.dependencies, inside, app: plugin.kind === "app", coreDependencies, isolated: !!plugin.isolated, own: plugin.package });
					if (reason) violations.push(`${relative(root, args.importer)}: "${args.path}" ${reason}`);
					// An app may use the system layer (@/…); those files are not scanned here, they are core.
					return local && !reason ? null : { external: true };
				});
				builder.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, (args) => {
					const source = readFileSync(args.path, "utf8");
					if (patchesGlobals(source)) violations.push(`${relative(root, args.path)}: patches a global`);
					return null;
				});
			},
		}],
	});
	if (violations.length) throw new Error(`Plugin ${plugin.id} breaks the import rules:\n  ${violations.join("\n  ")}`);
}

/** The connector the database named in the build environment needs. */
async function requiredPlugins(catalog) {
	// src/db/dialect.ts has no imports, so it can be loaded on its own.
	const { code } = await transform(readFileSync(join(root, "src", "db", "dialect.ts"), "utf8"), { loader: "ts", format: "esm" });
	const { resolveDatabaseConfig } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
	const driver = buildDatabaseDriver(process.env, resolveDatabaseConfig);
	// D1, and the SQLite files that imitate it, run through the D1 connector; the other drivers have their own.
	const viaD1 = !driver || LOCAL_DRIVERS.includes(driver);
	// Exactly one storage: the R2 binding of a Worker build unless B2 or S3 is named at build time.
	const storage = storageRequired(process.env);
	// Only the plugins the list names are downloaded, so a missing connector is a clear error, not a build that fails later.
	// An id written here may be an old name of a renamed plugin.
	const renamed = oldNameMap(catalog);
	const current = (id) => renamed.get(id) ?? id;
	const wanted = [...(viaD1 ? ["db-d1"] : []), ...(storage ? [storage] : [])].map(current);
	const problems = requiredPluginProblems(catalog, wanted, driver && !viaD1 ? [driver] : []);
	if (problems.length) throw new Error(problems.join("\n"));
	return catalog.filter((plugin) => (driver && plugin.driver === driver) || wanted.includes(plugin.id)).map((plugin) => plugin.id);
}

/** Drivers served by the D1 connector: the binding itself and the local SQLite files shaped like it. */
const LOCAL_DRIVERS = ["d1", "better-sqlite3", "bun-sqlite"];

/** Plugin folder name per dialect, under `packages/<plugin>/migrations/`. */
const MIGRATION_FOLDERS = { sqlite: "sqlite", postgres: "pg", mysql: "mysql" };
const BREAKPOINT = "--> statement-breakpoint";

/** The numbered SQL files of a plugin, per dialect. A baseline is the file whose name ends in `_baseline`. */
function readMigrationFiles(plugin) {
	const result = {};
	for (const [dialect, folder] of Object.entries(MIGRATION_FOLDERS)) {
		const directory = join(plugin.directory, "migrations", folder);
		const files = existsSync(directory) ? readdirSync(directory).filter((name) => name.endsWith(".sql")).sort() : [];
		result[dialect] = files.map((file) => ({
			name: file.replace(/\.sql$/, ""),
			...(/_baseline\.sql$/.test(file) ? { baseline: true } : {}),
			statements: readFileSync(join(directory, file), "utf8").split(BREAKPOINT).map((part) => part.trim()).filter(Boolean),
		}));
	}
	return result;
}

/** A plugin that owns tables ships a baseline and numbered files for all three dialects, with the same names. */
function checkMigrationFiles(plugin, files) {
	if (!plugin.tables?.length) {
		if (Object.values(files).some((list) => list.length)) throw new Error(`Plugin ${plugin.id} has migration files but lists no tables`);
		return;
	}
	const names = Object.fromEntries(Object.entries(files).map(([dialect, list]) => [dialect, list.map((file) => file.name).join(",")]));
	if (!files.sqlite.length || !files.sqlite[0].baseline) throw new Error(`App ${plugin.id} owns tables but has no 0000_baseline.sql in migrations/sqlite`);
	if (new Set(Object.values(names)).size !== 1) throw new Error(`App ${plugin.id}: the migration files differ between dialects (${JSON.stringify(names)})`);
}

/** Trigger functions a PostgreSQL baseline creates; cleanup drops them with the tables. */
function pluginFunctions(files) {
	return [...new Set(files.postgres.flatMap((file) => file.statements).flatMap((statement) => [...statement.matchAll(/CREATE (?:OR REPLACE )?FUNCTION ([A-Za-z0-9_]+)/gi)].map((match) => match[1])))];
}

const identifier = (id) => id.replace(/-(\w)/g, (_, letter) => letter.toUpperCase()).replace(/^\w/, (letter) => `plugin${letter.toUpperCase()}`);

async function main() {
	// A plugin that needs another by an old id keeps working: the dependency is read as the current id.
	const catalog = renameDependencies(readCatalog());
	validateOwnedTables(catalog, schemaTableNames(readFileSync(join(root, "src", "db", "schema", "index.ts"), "utf8")));
	const migrationFiles = new Map(catalog.map((plugin) => [plugin.id, readMigrationFiles(plugin)]));
	for (const plugin of catalog) checkMigrationFiles(plugin, migrationFiles.get(plugin.id));
	const listPath = join(root, "mailflare.config.json");
	let list = null;
	if (existsSync(listPath)) {
		try {
			list = parseListFile(readFileSync(listPath, "utf8"));
		} catch (error) {
			// An unreadable list builds everything rather than removing a feature.
			console.warn(`mailflare.config.json is unreadable, building every plugin: ${error.message}`);
		}
	}
	const coreVersion = readJson(join(root, "package.json")).version;
	validateSdkRanges(catalog, readJson(join(root, "src", "plugins", "sdk", "package.json")).version);
	validateListVersions(catalog, list?.entries);
	const preset = process.env.MAILFLARE_PLUGINS_PRESET?.trim() || undefined;
	const { ids, warnings } = selectPlugins({ catalog, list, preset, coreVersion, required: await requiredPlugins(catalog) });
	for (const warning of warnings) console.warn(warning);
	const selected = catalog.filter((plugin) => ids.includes(plugin.id));
	const entry = oldNameMap(catalog).get(list?.entry ?? "app-email") ?? list?.entry ?? "app-email";
	if (list?.entry && !selected.some((plugin) => plugin.id === entry && plugin.app)) console.warn(`"entry" in mailflare.config.json names "${entry}", which is not an app in this build; accounts open the default page`);
	// An app may open its own address, but not one Mailflare serves itself or another app owns.
	const coreAddresses = scanCorePaths(root);
	validateAppPaths(selected, coreAddresses);
	for (const plugin of selected) await guardImports(plugin);

	publishAppIcons(catalog);
	const output = join(root, "src", "plugins");
	const withUi = selected.filter((plugin) => plugin.ui);
	writeFileSync(join(output, "generated.ts"), `// Written by scripts/resolve-plugins.mjs. Server only.
import type { PluginDefinition } from "@mailflare/plugin-sdk";
${selected.map((plugin) => `import ${identifier(plugin.id)} from "${plugin.package}";\n`).join("")}
export const plugins: PluginDefinition[] = [${selected.map((plugin) => identifier(plugin.id)).join(", ")}];
`);
	writeFileSync(join(output, "generated-ui.tsx"), `"use client";

// Written by scripts/resolve-plugins.mjs. Kept apart from generated.ts so server code never reaches the browser.
import type { PluginUi } from "@mailflare/plugin-sdk/ui";
${withUi.map((plugin) => `import ${identifier(plugin.id)} from "${plugin.package}/ui";\n`).join("")}
export const pluginUis: PluginUi[] = [${withUi.map((plugin) => identifier(plugin.id)).join(", ")}];
`);
	const drivers = selected.filter((plugin) => plugin.databaseDriver);
	writeFileSync(join(output, "generated-db.ts"), `// Written by scripts/resolve-plugins.mjs. Database connectors, loaded before any plugin host exists.
import type { DatabaseDriverConnector } from "@mailflare/plugin-sdk";
${drivers.map((plugin) => `import ${identifier(plugin.id)} from "${plugin.package}/driver";\n`).join("")}
export const databaseDrivers: DatabaseDriverConnector[] = [${drivers.map((plugin) => identifier(plugin.id)).join(", ")}];
`);
	const connectors = selected.filter((plugin) => plugin.mailConnector);
	writeFileSync(join(output, "generated-mail.ts"), `// Written by scripts/resolve-plugins.mjs. Mail provider connectors. Server only.
import type { MailConnector } from "@mailflare/plugin-sdk/mail";
${connectors.map((plugin) => `import ${identifier(plugin.id)} from "${plugin.package}/mail";\n`).join("")}
// Each connector types its own send config; core only passes it back.
export const mailConnectors = [${connectors.map((plugin) => identifier(plugin.id)).join(", ")}] as unknown as MailConnector[];
`);
	const platform = selected.filter((plugin) => plugin.platformConnector);
	writeFileSync(join(output, "generated-platform.ts"), `// Written by scripts/resolve-plugins.mjs. Platform connectors: object storage and D1. Server only.
import type { PlatformConnector } from "@mailflare/plugin-sdk/platform";
${platform.map((plugin) => `import ${identifier(plugin.id)} from "${plugin.package}/platform";\n`).join("")}
export const platformConnectors: PlatformConnector[] = [${platform.map((plugin) => identifier(plugin.id)).join(", ")}];
`);
	const video = selected.filter((plugin) => plugin.videoProvider);
	writeFileSync(join(output, "generated-video.ts"), `// Written by scripts/resolve-plugins.mjs. Video providers for the Calls app. Server only.
import type { VideoProvider } from "@mailflare/plugin-sdk/video";
${video.map((plugin) => `import ${identifier(plugin.id)} from "${plugin.package}/video";\n`).join("")}
export const videoProviders: VideoProvider[] = [${video.map((plugin) => identifier(plugin.id)).join(", ")}];
`);
	const withRoutes = selected.filter((plugin) => plugin.appRoutes);
	writeFileSync(join(output, "generated-app-routes.ts"), `// Written by scripts/resolve-plugins.mjs. API handlers of the apps in this build. Server only.
${withRoutes.map((plugin) => `import ${identifier(plugin.id)} from "${plugin.package}/routes";\n`).join("")}
export const appRoutes: Record<string, Record<string, object>> = {${withRoutes.map((plugin) => ` "${plugin.id}": ${identifier(plugin.id)},`).join("")} };
`);
	const withPages = selected.filter((plugin) => plugin.appPages);
	writeFileSync(join(output, "generated-app-pages.tsx"), `"use client";

// Written by scripts/resolve-plugins.mjs. Screens of the apps in this build.
import type { ComponentType } from "react";
${withPages.map((plugin) => `import ${identifier(plugin.id)} from "${plugin.package}/pages";\n`).join("")}
export const appPages: Record<string, Record<string, ComponentType<any>>> = {${withPages.map((plugin) => ` "${plugin.id}": ${identifier(plugin.id)},`).join("")} };
`);
	// What the browser needs to know about the apps in this build: their menu entries and the addresses they own.
	const apps = selected.filter((plugin) => plugin.kind === "app" && plugin.app).sort((a, b) => a.app.order - b.app.order);
	writeFileSync(join(output, "generated-apps.ts"), `// Written by scripts/resolve-plugins.mjs. The apps in this build: menu entry and the addresses each one owns.
import type { BuiltApp } from "./app-types";

export const builtApps: BuiltApp[] = ${JSON.stringify(apps.map((plugin) => ({ id: plugin.id, name: plugin.name, labelKey: plugin.app.labelKey ?? null, href: plugin.app.href, icon: plugin.app.icon ?? "/icon-96.png", menu: !!plugin.app.menu, order: plugin.app.order, account: plugin.app.account ?? null, paths: [plugin.app.href, ...(plugin.app.pages ?? [])] })), null, "\t")};
`);
	// Migrations of the plugins in this build, each after the plugins it needs; the host applies them after core.
	const migrationPlugins = orderByDependencies(selected).filter((plugin) => plugin.tables?.length).map((plugin) => ({ id: plugin.id, tables: plugin.tables, migrations: migrationFiles.get(plugin.id) }));
	writeFileSync(join(output, "generated-migrations.json"), `${JSON.stringify({ plugins: migrationPlugins }, null, "\t")}\n`);
	const available = catalog.map(({ directory, mailConnector, provider, sends, id, tables, files, isolated, sdk, repository, cleanupBlocked, dataRemoval, name, description, version, kind, legacy, required, requires, uses, mailflare, capabilities, driver, app, oldNames }) => {
		const requiresMap = dependencyMap(requires, `${id} requires`);
		const usesMap = dependencyMap(uses, `${id} uses`);
		return {
			...(driver ? { driver } : {}),
			// A mail connector's provider id: `provider` in the manifest, else the plugin id without its `email-`.
			...(mailConnector ? { provider: provider ?? id.replace(/^email-/, "") } : {}),
			...(app ? { app } : {}),
			...(sends ? { sends: true } : {}),
			...(tables?.length ? { tables, functions: pluginFunctions(migrationFiles.get(id)) } : {}),
			...(files?.length ? { files } : {}),
			...(isolated ? { isolated: true } : {}),
			...(sdk ? { sdk } : {}),
			...(oldNames?.length ? { oldNames } : {}),
			...(repository ? { repository } : {}),
			...(cleanupBlocked ? { cleanupBlocked } : {}),
			...(dataRemoval ? { dataRemoval } : {}),
			id,
			name,
			description: description ?? null,
			version,
			kind: kind ?? "feature",
			legacy: !!legacy,
			required: !!required,
			mailflare: mailflare ?? null,
			requires: Object.keys(requiresMap),
			requiresRanges: requiresMap,
			uses: Object.keys(usesMap),
			usesRanges: usesMap,
			capabilities: capabilities ?? [],
		};
	});
	const buildId = createHash("sha256").update(JSON.stringify([coreVersion, ids, available.map((plugin) => [plugin.id, plugin.version])])).digest("hex").slice(0, 16);
	writeFileSync(join(output, "catalog.json"), `${JSON.stringify({ buildId, coreVersion, organization: PLUGIN_ORGANIZATION, preset: preset ?? null, entry, coreAddresses, included: ids, available }, null, "\t")}\n`);
	console.log(`Plugins in this build: ${ids.join(", ") || "none"}`);
}

main().catch((error) => {
	console.error(error.message);
	process.exit(1);
});
