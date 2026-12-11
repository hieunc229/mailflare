#!/usr/bin/env node
/**
 * Wraps every handler of the routes an app owns in `appGate`, so a switched-off app answers 404. Safe to run
 * again: wrapped handlers are skipped. The owned directories come from `mailflare.app.routes` of each app package and hold the handlers under `src/routes` of that package; the files left in `src/app/api` only hand over to them.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

export function routeFiles(directory) {
	if (!existsSync(directory)) return [];
	return readdirSync(directory).flatMap((name) => {
		const path = join(directory, name);
		if (statSync(path).isDirectory()) return routeFiles(path);
		return name === "route.ts" ? [path] : [];
	});
}

export function ownedRoutes() {
	const owned = [];
	for (const directory of readdirSync(join(root, "packages"))) {
		const manifest = join(root, "packages", directory, "package.json");
		if (!existsSync(manifest)) continue;
		const { mailflare } = JSON.parse(readFileSync(manifest, "utf8"));
		if (mailflare?.kind !== "app" || !mailflare.app) continue;
		for (const route of mailflare.app.routes ?? []) for (const file of routeFiles(join(root, "packages", directory, "src", "routes", route))) owned.push({ app: mailflare.id, file });
	}
	return owned;
}

/** The wrapped source, or null when nothing needs wrapping. */
export function gateSource(source, app) {
	let next = source;
	const wrapped = [];
	for (const method of METHODS) {
		const declaration = new RegExp(`^export (async )?function ${method}\\(`, "m");
		if (!declaration.test(next)) continue;
		next = next.replace(declaration, (_, asyncKeyword = "") => `${asyncKeyword}function ${method.toLowerCase()}Handler(`);
		wrapped.push(method);
	}
	if (!wrapped.length) return null;
	const gateImport = 'import { appGate } from "@/lib/apps/gate";\n';
	if (!next.includes(gateImport)) {
		const imports = [...next.matchAll(/^import [^;]*;\n/gm)];
		const last = imports.at(-1);
		const at = last ? last.index + last[0].length : 0;
		next = `${next.slice(0, at)}${gateImport}${next.slice(at)}`;
	}
	return `${next.trimEnd()}\n\n${wrapped.map((method) => `export const ${method} = appGate("${app}", ${method.toLowerCase()}Handler);`).join("\n")}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	let changed = 0;
	for (const { app, file } of ownedRoutes()) {
		const result = gateSource(readFileSync(file, "utf8"), app);
		if (result) {
			writeFileSync(file, result);
			changed += 1;
		}
	}
	console.log(`Gated ${changed} route files`);
}
