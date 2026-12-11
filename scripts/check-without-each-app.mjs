#!/usr/bin/env node
/**
 * Proves the soft links hold: for each app, builds the project without it (resolver, type check, Worker build).
 * An app that another app only `uses` must leave the rest working; one that is `required` must be refused by the resolver.
 *
 *   node scripts/check-without-each-app.mjs [--build]   # --build adds `npm run build` (slow)
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const listFile = join(root, "mailflare.config.json");
const saved = existsSync(listFile) ? readFileSync(listFile, "utf8") : null;
const manifests = readdirSync(join(root, "packages")).map((name) => JSON.parse(readFileSync(join(root, "packages", name, "package.json"), "utf8")).mailflare).filter(Boolean);
const apps = manifests.filter((manifest) => manifest.kind === "app").map((manifest) => manifest.id);
const all = manifests.map((manifest) => manifest.id);
const versions = Object.fromEntries(readdirSync(join(root, "packages")).map((name) => JSON.parse(readFileSync(join(root, "packages", name, "package.json"), "utf8"))).filter((pkg) => pkg.mailflare).map((pkg) => [pkg.mailflare.id, pkg.version]));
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
const run = (command, args) => spawnSync(command, args, { cwd: root, encoding: "utf8", env: { ...process.env, MAILFLARE_PLUGINS_PRESET: "" } });
let failed = 0;
try {
	for (const app of apps.filter((id) => !only || only.includes(id))) {
		writeFileSync(listFile, JSON.stringify({ plugins: Object.fromEntries(all.filter((id) => !withDependents(app).has(id)).map((id) => [id, versions[id]])) }));
		const steps = [["resolve", "node", ["scripts/resolve-plugins.mjs"]], ["types", "npx", ["tsc", "--noEmit"]], ...(process.argv.includes("--build") ? [["build", "npm", ["run", "build"]]] : [])];
		let outcome = "ok";
		for (const [name, command, args] of steps) {
			const result = run(command, args);
			if (result.status !== 0) {
				outcome = `${name} failed: ${(result.stderr || result.stdout).trim().split("\n").slice(-3).join(" | ").slice(0, 300)}`;
				break;
			}
		}
		if (outcome !== "ok") failed += 1;
		console.log(`without ${app}: ${outcome}`);
	}
} finally {
	if (saved === null) rmSync(listFile, { force: true });
	else writeFileSync(listFile, saved);
	run("node", ["scripts/resolve-plugins.mjs"]);
}
process.exit(failed ? 1 : 0);
