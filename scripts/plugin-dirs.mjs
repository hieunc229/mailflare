import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** The folder of every plugin in `packages/`, by plugin id. */
export function pluginDirectories(root) {
	const found = new Map();
	const parent = join(root, "packages");
	for (const name of existsSync(parent) ? readdirSync(parent).sort() : []) {
		const manifest = join(parent, name, "package.json");
		if (!existsSync(manifest)) continue;
		const id = JSON.parse(readFileSync(manifest, "utf8")).mailflare?.id;
		if (id) found.set(id, join(parent, name));
	}
	return found;
}
