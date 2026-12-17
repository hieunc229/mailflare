#!/usr/bin/env node
/**
 * Run by .github/workflows/plugin-update.yml in the installation repository. Reads the admin's changes from the
 * CHANGES environment variable (never from the command line or a shell string), applies them to mailflare.config.json,
 * checks that every changed plugin's release can be downloaded and is the plugin and version it claims, and writes the
 * file. The workflow then commits and pushes once, which is what deploys.
 *
 * CHANGES  JSON `{ "set": { "<name>": "<version>" }, "remove": ["<name>"] }`
 * BASE     git blob id of mailflare.config.json the admin saw, or `none` when there was no file. A different file means
 *          someone changed it since, and nothing is written.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fetchPinnedPlugins } from "./fetch-plugins-utils.mjs";
import { applyChanges, changedEntries, parseChanges } from "./plugin-changes-utils.mjs";

const fail = (message) => {
	console.error(`::error::${message.replace(/\r?\n/g, " ")}`);
	process.exit(1);
};

try {
	const changes = parseChanges(process.env.CHANGES ?? "");
	const base = (process.env.BASE ?? "").trim();
	if (base !== "none" && !/^[0-9a-f]{40}$/.test(base)) fail("BASE must be a git object id or \"none\"");
	const file = "mailflare.config.json";
	const present = existsSync(file);
	const current = present ? execFileSync("git", ["hash-object", file], { encoding: "utf8" }).trim() : "none";
	if (current !== base) fail("mailflare.config.json changed after the admin opened it; open the plugin screen again and repeat the change");
	const before = present ? readFileSync(file, "utf8") : null;
	const beforePlugins = before ? (JSON.parse(before).plugins ?? {}) : {};
	const { text, plugins } = applyChanges(before, changes);
	const changed = changedEntries(beforePlugins, plugins);
	// Every changed plugin must download, and be the plugin and version its name says.
	const staging = mkdtempSync(join(tmpdir(), "mailflare-check-"));
	try {
		fetchPinnedPlugins({ root: staging, pins: Object.fromEntries(changed.map((entry) => [entry.id, { repo: entry.repo, version: entry.version }])) });
	} finally {
		rmSync(staging, { recursive: true, force: true });
	}
	writeFileSync(file, text);
	const lines = [...changed.map((entry) => `- ${entry.id} ${entry.version}`), ...changes.remove.map((name) => `- removed ${name}`)];
	console.log(`Plugin list changed:\n${lines.join("\n")}`);
	if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Plugin list changed\n\n${lines.join("\n")}\n`);
} catch (error) {
	fail(error instanceof Error ? error.message : "The plugin list could not be changed");
}
