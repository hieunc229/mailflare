import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parsePinnedPlugins } from "./resolve-plugins-utils.mjs";

const MARKER = ".mailflare-source.json";

/** Where a pinned plugin's repository is cloned from. `owner/name` is GitHub; a local path or URL is for tests and mirrors. */
export const repositoryUrl = (repo, base = process.env.MAILFLARE_PLUGIN_REPOSITORY_BASE) => `${(base || "https://github.com").replace(/\/$/, "")}/${repo}.git`;

/**
 * Makes `external/` hold exactly the plugins the list file pins, each at its release tag `v<version>`: clones what is
 * missing or at another version, leaves what already matches, and removes what is no longer pinned. Returns what changed,
 * so a caller knows whether the workspace links must be refreshed (`npm install`).
 */
export function fetchPinnedPlugins({ root, pins, clone = defaultClone, base }) {
	const externalDir = join(root, "external");
	const wanted = parsePinnedPlugins(pins);
	const changed = { added: [], updated: [], removed: [] };
	mkdirSync(externalDir, { recursive: true });
	for (const name of readdirSync(externalDir)) {
		if (!wanted[name] && existsSync(join(externalDir, name, MARKER))) {
			rmSync(join(externalDir, name), { recursive: true, force: true });
			changed.removed.push(name);
		}
	}
	for (const [id, pin] of Object.entries(wanted)) {
		const target = join(externalDir, id);
		const marker = join(target, MARKER);
		const have = existsSync(marker) ? JSON.parse(readFileSync(marker, "utf8")) : null;
		if (have && have.repo === pin.repo && have.version === pin.version) continue;
		const staging = mkdtempSync(join(tmpdir(), "mailflare-plugin-"));
		try {
			clone(repositoryUrl(pin.repo, base), `v${pin.version}`, staging);
			if (!existsSync(join(staging, "package.json"))) throw new Error(`${pin.repo} v${pin.version} has no package.json at its root`);
			rmSync(join(staging, ".git"), { recursive: true, force: true });
			const manifest = JSON.parse(readFileSync(join(staging, "package.json"), "utf8"));
			if (manifest.mailflare?.id !== id) throw new Error(`${pin.repo} v${pin.version} is plugin "${manifest.mailflare?.id}", not "${id}"`);
			if (manifest.version !== pin.version) throw new Error(`${pin.repo} tag v${pin.version} holds version ${manifest.version}`);
			writeFileSync(join(staging, MARKER), `${JSON.stringify({ repo: pin.repo, version: pin.version })}\n`);
			rmSync(target, { recursive: true, force: true });
			cpSync(staging, target, { recursive: true });
			(have ? changed.updated : changed.added).push(id);
		} finally {
			rmSync(staging, { recursive: true, force: true });
		}
	}
	return changed;
}

function defaultClone(url, tag, destination) {
	execFileSync("git", ["clone", "--quiet", "--depth", "1", "--branch", tag, url, destination], { stdio: ["ignore", "inherit", "inherit"] });
}
