#!/usr/bin/env node
/**
 * The plugin SDK's `host` surface: what an app may take from the system.
 *
 * `packages/plugin-sdk/host-surface.json` lists the core modules apps may use. For each, this writes a one-line facade
 * `packages/plugin-sdk/src/host/<path>.ts` that re-exports the module, and apps import
 * `@mailflare/plugin-sdk/host/<path>` instead of `@/<path>`. The list is the contract: a module reaches apps only by being
 * on it, and the SDK version changes when it does. An isolated app (and, in the end, every app) may import nothing else.
 *
 *   node scripts/generate-sdk-host.mjs           # write the facades from the list
 *   node scripts/generate-sdk-host.mjs --adopt   # add every `@/…` an app still imports to the list, rewrite those imports
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sdk = join(root, "packages", "plugin-sdk");
const surfacePath = join(sdk, "host-surface.json");
const hostDir = join(sdk, "src", "host");
const SPECIFIER = /(\bfrom\s+|\bimport\(\s*|\bimport\s+|\bexport\s+\*\s+from\s+)(["'])@\/([^"']+)\2/g;

const candidates = (path) => ["", ".ts", ".tsx", "/index.ts", "/index.tsx", ".d.ts"].map((suffix) => join(root, "src", path + suffix));
function resolveTarget(path) {
	return candidates(path).find((file) => existsSync(file) && statSync(file).isFile()) ?? null;
}

/** `export default` anywhere (or a re-exported default) means the facade must forward it. */
const hasDefault = (file) => /\bexport\s+default\b|\bas\s+default\b/.test(readFileSync(file, "utf8"));

function files(directory) {
	if (!existsSync(directory)) return [];
	return readdirSync(directory).flatMap((name) => {
		const path = join(directory, name);
		return statSync(path).isDirectory() ? (name === "node_modules" || name === ".guard" ? [] : files(path)) : /\.(ts|tsx)$/.test(name) ? [path] : [];
	});
}

const readSurface = () => (existsSync(surfacePath) ? JSON.parse(readFileSync(surfacePath, "utf8")) : []);

function writeFacades(surface) {
	rmSync(hostDir, { recursive: true, force: true });
	for (const path of surface) {
		const target = resolveTarget(path);
		if (!target) throw new Error(`host-surface.json lists "${path}", which is not a module in src/`);
		const file = join(hostDir, `${path}.ts`);
		mkdirSync(dirname(file), { recursive: true });
		const typesOnly = target.endsWith(".d.ts");
		const lines = [`// Written by scripts/generate-sdk-host.mjs from host-surface.json. Do not edit.`];
		lines.push(typesOnly ? `export type * from "@/${path}";` : `export * from "@/${path}";`);
		if (!typesOnly && hasDefault(target)) lines.push(`export { default } from "@/${path}";`);
		writeFileSync(file, `${lines.join("\n")}\n`);
	}
}

if (process.argv.includes("--rebuild")) {
	// The list becomes exactly what apps import now (after a module moved into an app, its entry goes).
	const used = new Set();
	for (const app of readdirSync(join(root, "packages")).filter((name) => name.startsWith("plugin-app-")))
		for (const file of files(join(root, "packages", app, "src"))) for (const [, path] of readFileSync(file, "utf8").matchAll(/["']@mailflare\/plugin-sdk\/host\/([^"']+)["']/g)) used.add(path);
	writeFileSync(surfacePath, `${JSON.stringify([...used].sort(), null, "\t")}\n`);
}
if (process.argv.includes("--adopt")) {
	const surface = new Set(readSurface());
	for (const app of readdirSync(join(root, "packages")).filter((name) => name.startsWith("plugin-app-"))) {
		for (const file of files(join(root, "packages", app, "src"))) {
			const source = readFileSync(file, "utf8");
			const next = source.replace(SPECIFIER, (whole, lead, quote, path) => {
				if (!resolveTarget(path)) throw new Error(`${relative(root, file)}: cannot find @/${path}`);
				surface.add(path);
				return `${lead}${quote}@mailflare/plugin-sdk/host/${path}${quote}`;
			});
			if (next !== source) writeFileSync(file, next);
		}
	}
	writeFileSync(surfacePath, `${JSON.stringify([...surface].sort(), null, "\t")}\n`);
}
writeFacades(readSurface());
console.log(`SDK host surface: ${readSurface().length} modules`);
