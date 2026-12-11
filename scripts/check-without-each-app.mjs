#!/usr/bin/env node
/**
 * Proves the soft links hold: for each app, builds the project without it (resolver, type check, Worker build).
 * An app that another app only `uses` must leave the rest working; one that is `required` must be refused by the resolver.
 *
 *   node scripts/check-without-each-app.mjs [--build]   # --build adds `npm run build` (slow)
 */
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifests = readdirSync(join(root, "packages")).map((name) => JSON.parse(readFileSync(join(root, "packages", name, "package.json"), "utf8")).mailflare).filter(Boolean);
const apps = manifests.filter((manifest) => manifest.kind === "app").map((manifest) => manifest.id);
const all = manifests.map((manifest) => manifest.id);
/** The plugin and everything that requires it (a plugin cannot stay when what it requires is gone). */
function withDependents(id) {
	const gone = new Set([id]);
	for (let grew = true; grew; ) {
		grew = false;
		for (const manifest of manifests) {
			if (gone.has(manifest.id) || !Object.keys(manifest.requires ?? {}).some((needed) => gone.has(needed))) continue;
			gone.add(manifest.id);
			grew = true;
		}
	}
	return gone;
}
const only = process.argv.find((arg) => arg.startsWith("--only="))?.slice(7)?.split(",");
const run = (command, args, without = []) => spawnSync(command, args, { cwd: root, encoding: "utf8", env: { ...process.env, MAILFLARE_PLUGINS_PRESET: "", MAILFLARE_PLUGINS_WITHOUT: without.join(",") } });
let failed = 0;
try {
	for (const app of apps.filter((id) => !only || only.includes(id))) {
		const without = [...withDependents(app)];
		const steps = [["resolve", "node", ["scripts/resolve-plugins.mjs"]], ["types", "npx", ["tsc", "--noEmit"]], ...(process.argv.includes("--build") ? [["build", "npm", ["run", "build"]]] : [])];
		let outcome = "ok";
		for (const [name, command, args] of steps) {
			const result = run(command, args, without);
			if (result.status !== 0) {
				outcome = `${name} failed: ${(result.stderr || result.stdout).trim().split("\n").slice(-3).join(" | ").slice(0, 300)}`;
				break;
			}
		}
		if (outcome !== "ok") failed += 1;
		console.log(`without ${app}: ${outcome}`);
	}
} finally {
	run("node", ["scripts/resolve-plugins.mjs"]);
}
process.exit(failed ? 1 : 0);
