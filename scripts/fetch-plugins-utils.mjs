import { execFileSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parsePinnedPlugins } from "./resolve-plugins-utils.mjs";

/** Where a pinned plugin's repository is cloned from. `owner/name` is GitHub; a local path or URL is for tests and mirrors. */
export const repositoryUrl = (repo, base = process.env.MAILFLARE_PLUGIN_REPOSITORY_BASE) => `${(base || "https://github.com").replace(/\/$/, "")}/${repo}.git`;

/**
 * Makes sure `packages/plugin-<id>` holds each plugin of `pins` at its release tag `v<version>`, judged by the folder's
 * own package.json (its version, and `mailflare.repository` when it names one): clones what is missing or differs, and
 * leaves what matches. A folder with `.git` is someone's own checkout and is never touched. Nothing else is removed: a
 * plugin the list no longer names is simply not built. Returns what changed.
 */
export function fetchPinnedPlugins({ root, pins, clone = defaultClone, base }) {
	const packagesDir = join(root, "packages");
	const changed = { added: [], updated: [] };
	mkdirSync(packagesDir, { recursive: true });
	for (const [id, pin] of Object.entries(parsePinnedPlugins(pins))) {
		const target = join(packagesDir, `plugin-${id}`);
		if (existsSync(join(target, ".git"))) continue;
		const file = join(target, "package.json");
		const have = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
		if (have && have.version === pin.version && (have.mailflare?.repository ?? pin.repo) === pin.repo) continue;
		const staging = mkdtempSync(join(tmpdir(), "mailflare-plugin-"));
		try {
			clone(repositoryUrl(pin.repo, base), `v${pin.version}`, staging);
			if (!existsSync(join(staging, "package.json"))) throw new Error(`${pin.repo} v${pin.version} has no package.json at its root`);
			rmSync(join(staging, ".git"), { recursive: true, force: true });
			const manifest = JSON.parse(readFileSync(join(staging, "package.json"), "utf8"));
			if (manifest.mailflare?.id !== id) throw new Error(`${pin.repo} v${pin.version} is plugin "${manifest.mailflare?.id}", not "${id}"`);
			if (manifest.version !== pin.version) throw new Error(`${pin.repo} tag v${pin.version} holds version ${manifest.version}`);
			rmSync(target, { recursive: true, force: true });
			cpSync(staging, target, { recursive: true });
			(have ? changed.updated : changed.added).push(id);
		} finally {
			rmSync(staging, { recursive: true, force: true });
		}
	}
	return changed;
}

/**
 * Links every folder of `packages/` into `node_modules` under its package name, under `node_modules/@mailflare`.
 * Plugins are not npm workspaces (the lock file would list them), so without this they could not be imported.
 */
export function linkPlugins(root) {
	const packagesDir = join(root, "packages");
	for (const name of existsSync(packagesDir) ? readdirSync(packagesDir) : []) {
		const manifest = join(packagesDir, name, "package.json");
		if (!existsSync(manifest)) continue;
		const link = join(root, "node_modules", ...JSON.parse(readFileSync(manifest, "utf8")).name.split("/"));
		if (existsSync(link)) continue;
		// A link left pointing at a removed folder.
		if (lstatSync(link, { throwIfNoEntry: false })) rmSync(link, { force: true });
		mkdirSync(dirname(link), { recursive: true });
		symlinkSync(join(packagesDir, name), link, "junction");
	}
}

function defaultClone(url, tag, destination) {
	execFileSync("git", ["clone", "--quiet", "--depth", "1", "--branch", tag, url, destination], { stdio: ["ignore", "inherit", "inherit"] });
}
