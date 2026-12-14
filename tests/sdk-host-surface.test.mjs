import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { pluginDirectories } from "../scripts/plugin-dirs.mjs";
import test from "node:test";

const root = join(import.meta.dirname, "..");
const surface = JSON.parse(readFileSync(join(root, "src/plugins/sdk/host-surface.json"), "utf8"));
const apps = [...pluginDirectories(root)].filter(([id]) => id.startsWith("app-")).map(([, directory]) => directory);
const walk = (dir) => readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? walk(path) : /\.(ts|tsx)$/.test(name) ? [path] : []; });

test("every app is isolated and imports no core code directly", () => {
	for (const app of apps) {
		const manifest = JSON.parse(readFileSync(join(app, "package.json"), "utf8")).mailflare;
		assert.equal(manifest.isolated, true, `${app} is not marked isolated`);
		for (const file of walk(join(app, "src"))) assert.doesNotMatch(readFileSync(file, "utf8"), /(?:from\s+|import\(\s*|import\s+)["']@\//, `${file} imports core directly`);
	}
});

test("every module apps use is on the host surface, and every listed module has its facade", () => {
	const listed = new Set(surface);
	for (const app of apps) for (const file of walk(join(app, "src"))) for (const [, path] of readFileSync(file, "utf8").matchAll(/["']@mailflare\/plugin-sdk\/host\/([^"']+)["']/g)) assert.ok(listed.has(path), `${path} (used by ${file}) is not in host-surface.json`);
	for (const path of surface) assert.ok(existsSync(join(root, "src/plugins/sdk/host", `${path}.ts`)), `facade for ${path} is missing; run node scripts/generate-sdk-host.mjs`);
});
