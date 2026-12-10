import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const scratch = mkdtempSync(join(tmpdir(), "mailflare-update-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

// The workflow's "Replace repository with upstream source" step, run for real against local repositories.
const workflow = readFileSync(join(root, ".github/workflows/deploy-update.yml"), "utf8");
const stepStart = workflow.indexOf("- name: Replace repository with upstream source");
const script = workflow.slice(workflow.indexOf("run: |\n", stepStart) + "run: |\n".length, workflow.indexOf("      - name: Push update"))
	.split("\n").map((line) => line.replace(/^ {10}/, "")).join("\n");

const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.test", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.test" };
const git = (cwd, ...args) => execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();

function scenario({ withList }) {
	const base = mkdtempSync(join(scratch, "case-"));
	const upstream = join(base, "upstream");
	mkdirSync(upstream);
	git(upstream, "init", "-q", "-b", "main");
	writeFileSync(join(upstream, "app.txt"), "v1");
	git(upstream, "add", "-A");
	git(upstream, "commit", "-q", "-m", "v1");
	const install = join(base, "install");
	execFileSync("git", ["clone", "-q", upstream, install], { env });
	git(install, "config", "user.name", "t");
	git(install, "config", "user.email", "t@example.test");
	const list = `${JSON.stringify({ include: [], plugins: { "app-demo": { repo: "acme/app-demo", version: "1.2.3" } } }, null, "\t")}\n`;
	if (withList) {
		writeFileSync(join(install, "mailflare.plugins.json"), list);
		git(install, "add", "-A");
		git(install, "commit", "-q", "-m", "installation list");
	}
	writeFileSync(join(upstream, "app.txt"), "v2");
	git(upstream, "commit", "-q", "-am", "v2");
	const target = git(upstream, "rev-parse", "HEAD");
	const gitConfig = join(base, "gitconfig");
	writeFileSync(gitConfig, `[url "${upstream}"]\n\tinsteadOf = https://github.com/acme/mailflare.git\n`);
	const run = () => spawnSync("bash", ["-c", script], { cwd: install, encoding: "utf8", env: { ...env, GIT_CONFIG_GLOBAL: gitConfig, UPDATE_SOURCE_REPOSITORY: "acme/mailflare", TARGET: target, GH_TOKEN: "x", GITHUB_REF_NAME: "main", RUNNER_TEMP: base } });
	return { install, list, run, target };
}

test("an update replaces the tree but keeps the installation's plugin list and the pinned versions in it", () => {
	const { install, list, run } = scenario({ withList: true });
	const result = run();
	assert.equal(result.status, 0, result.stderr + result.stdout);
	assert.equal(readFileSync(join(install, "app.txt"), "utf8"), "v2");
	assert.equal(readFileSync(join(install, "mailflare.plugins.json"), "utf8"), list);
	assert.match(git(install, "ls-files"), /mailflare\.plugins\.json/);
	assert.match(git(install, "log", "-1", "--format=%s"), /^Update Mailflare from/);
});

test("a second update to the same target changes nothing and makes no commit, so no extra build starts", () => {
	const { install, run } = scenario({ withList: true });
	run();
	const head = git(install, "rev-parse", "HEAD");
	const again = run();
	assert.equal(again.status, 0, again.stderr);
	assert.match(again.stdout, /already up to date/i);
	assert.equal(git(install, "rev-parse", "HEAD"), head);
});

test("an installation without a plugin list updates as before and does not get one", () => {
	const { install, run } = scenario({ withList: false });
	const result = run();
	assert.equal(result.status, 0, result.stderr + result.stdout);
	assert.equal(readFileSync(join(install, "app.txt"), "utf8"), "v2");
	assert.equal(existsSync(join(install, "mailflare.plugins.json")), false);
});
