#!/usr/bin/env node
/**
 * Downloads the plugins `mailflare.config.json` lists that Mailflare does not ship in `packages/`, each at its exact
 * version, into `external/<id>` (a workspace like `packages/*`). A name without an owner comes from the main
 * organization, `owner/name` from that GitHub account. Run before the resolver; nothing to download does nothing.
 * When something changed the workspace links are stale: run `npm install` after this.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchPinnedPlugins } from "./fetch-plugins-utils.mjs";
import { parseListFile, pluginDownloads } from "./resolve-plugins-utils.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const listPath = join(root, "mailflare.config.json");
let entries = [];
if (existsSync(listPath)) {
	try {
		entries = parseListFile(readFileSync(listPath, "utf8")).entries;
	} catch (error) {
		console.warn(`mailflare.config.json is unreadable, downloading no plugins: ${error.message}`);
	}
}
const packagesDir = join(root, "packages");
const bundled = new Map();
for (const directory of existsSync(packagesDir) ? readdirSync(packagesDir) : []) {
	const manifest = join(packagesDir, directory, "package.json");
	if (!existsSync(manifest)) continue;
	const pkg = JSON.parse(readFileSync(manifest, "utf8"));
	if (pkg.mailflare?.id) bundled.set(pkg.mailflare.id, pkg.version);
}
let pins;
try {
	pins = pluginDownloads(entries, bundled);
} catch (error) {
	console.error(error.message);
	process.exit(1);
}
if (!Object.keys(pins).length && !existsSync(join(root, "external"))) process.exit(0);
let changed;
try {
	changed = fetchPinnedPlugins({ root, pins });
} catch (error) {
	// The source is down, or the release is not there: the build stops rather than going on without the plugin.
	const wanted = Object.entries(pins).map(([id, pin]) => `${id} ${pin.version} (${pin.repo})`).join(", ");
	console.error(`Could not download the plugins mailflare.config.json lists: ${wanted}. ${error.message.split("\n")[0]}`);
	process.exit(1);
}
for (const [what, ids] of Object.entries(changed)) if (ids.length) console.log(`Plugins ${what}: ${ids.join(", ")}`);
if (Object.values(changed).some((ids) => ids.length)) console.log('Run "npm install" so the workspace links match.');
