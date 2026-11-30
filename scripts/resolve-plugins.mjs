#!/usr/bin/env node
/**
 * Chooses the plugins of this build and writes `src/plugins/generated*` with static imports, so a plugin that
 * is not listed never reaches the bundle. Runs before every dev server, build and test (`db:bundle`).
 *
 * Inputs: packages/* with a "mailflare" field in package.json, `mailflare.plugins.json`, and the optional
 * MAILFLARE_PLUGINS_PRESET (minimal, full, legacy).
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { build, transform } from "esbuild";
import { buildDatabaseDriver, importViolation, parseListFile, patchesGlobals, selectPlugins } from "./resolve-plugins-utils.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const packagesDir = join(root, "packages");
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

function readCatalog() {
	return readdirSync(packagesDir)
		.sort()
		.flatMap((directory) => {
			const manifest = join(packagesDir, directory, "package.json");
			if (!existsSync(manifest)) return [];
			const pkg = readJson(manifest);
			if (!pkg.mailflare) return [];
			return [{ ...pkg.mailflare, package: pkg.name, version: pkg.version, directory: join(packagesDir, directory), dependencies: Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies }), ui: !!pkg.exports?.["./ui"], databaseDriver: !!pkg.exports?.["./driver"], mailConnector: !!pkg.exports?.["./mail"] }];
		});
}

/** Fails the build when a plugin imports anything but the SDK and its own dependencies, or patches a global. */
async function guardImports(plugin) {
	const violations = [];
	const entries = [join(plugin.directory, "src", "index.ts"), ...(plugin.ui ? [join(plugin.directory, "src", "ui.tsx")] : []), ...(plugin.databaseDriver ? [join(plugin.directory, "src", "driver.ts")] : []), ...(plugin.mailConnector ? [join(plugin.directory, "src", "mail.ts")] : [])];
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
					const reason = importViolation(args.path, { dependencies: plugin.dependencies, inside });
					if (reason) violations.push(`${relative(root, args.importer)}: "${args.path}" ${reason}`);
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
	return catalog.filter((plugin) => driver && plugin.driver === driver).map((plugin) => plugin.id);
}

const identifier = (id) => id.replace(/-(\w)/g, (_, letter) => letter.toUpperCase()).replace(/^\w/, (letter) => `plugin${letter.toUpperCase()}`);

async function main() {
	const catalog = readCatalog();
	const listPath = join(root, "mailflare.plugins.json");
	let list = null;
	if (existsSync(listPath)) {
		try {
			list = parseListFile(readFileSync(listPath, "utf8"));
		} catch (error) {
			// An unreadable list keeps every former core feature rather than removing one.
			console.warn(`mailflare.plugins.json is unreadable, keeping all former core features: ${error.message}`);
		}
	}
	const coreVersion = readJson(join(root, "package.json")).version;
	const preset = process.env.MAILFLARE_PLUGINS_PRESET?.trim() || undefined;
	const { ids, warnings } = selectPlugins({ catalog, list, preset, coreVersion, required: await requiredPlugins(catalog) });
	for (const warning of warnings) console.warn(warning);
	const selected = catalog.filter((plugin) => ids.includes(plugin.id));
	for (const plugin of selected) await guardImports(plugin);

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
	const available = catalog.map(({ id, name, description, version, kind, legacy, requires, capabilities, driver }) => ({ ...(driver ? { driver } : {}), id, name, description: description ?? null, version, kind: kind ?? "feature", legacy: !!legacy, requires: requires ?? [], capabilities: capabilities ?? [] }));
	const buildId = createHash("sha256").update(JSON.stringify([coreVersion, ids, available.map((plugin) => [plugin.id, plugin.version])])).digest("hex").slice(0, 16);
	writeFileSync(join(output, "catalog.json"), `${JSON.stringify({ buildId, preset: preset ?? null, included: ids, available }, null, "\t")}\n`);
	console.log(`Plugins in this build: ${ids.join(", ") || "none"}`);
}

main().catch((error) => {
	console.error(error.message);
	process.exit(1);
});
