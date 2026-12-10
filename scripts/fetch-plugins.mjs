#!/usr/bin/env node
/**
 * Fetches the plugins that `mailflare.plugins.json` pins (`plugins`: id → repository and exact version) into
 * `external/<id>`, which is a workspace like `packages/*`. Run before the resolver; a build without pins does nothing.
 * When something changed the workspace links are stale: run `npm install` after this.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchPinnedPlugins } from "./fetch-plugins-utils.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const listPath = join(root, "mailflare.plugins.json");
let pins = {};
if (existsSync(listPath)) {
	try {
		pins = JSON.parse(readFileSync(listPath, "utf8")).plugins ?? {};
	} catch (error) {
		console.warn(`mailflare.plugins.json is unreadable, fetching no plugins: ${error.message}`);
	}
}
if (!Object.keys(pins).length && !existsSync(join(root, "external"))) process.exit(0);
const changed = fetchPinnedPlugins({ root, pins });
for (const [what, ids] of Object.entries(changed)) if (ids.length) console.log(`Plugins ${what}: ${ids.join(", ")}`);
if (Object.values(changed).some((ids) => ids.length)) console.log('Run "npm install" so the workspace links match.');
