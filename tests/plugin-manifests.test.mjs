import assert from "node:assert/strict";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { pluginDirectories } from "../scripts/plugin-dirs.mjs";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const directories = pluginDirectories(root);
const names = [...directories.keys()].map((id) => `plugin-${id}`);
const directory = (name) => directories.get(name.slice("plugin-".length));
const read = (name) => JSON.parse(readFileSync(join(directory(name), "package.json"), "utf8"));
const KINDS = new Set(["app", "provider", "database", "feature"]);

test("there are plugins to check", () => assert.ok(names.length >= 20));

for (const name of names) {
	const pkg = read(name);
	const manifest = pkg.mailflare;
	test(`${name}: manifest has an id, name, version and the SDK as a dependency`, () => {
		assert.ok(manifest, "package.json has a mailflare block");
		assert.match(manifest.id, /^[a-z][a-z0-9-]{1,40}$/);
		assert.ok(manifest.name, "has a name");
		assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
		assert.ok(pkg.dependencies?.["@mailflare/plugin-sdk"], "depends on the SDK");
		assert.ok(KINDS.has(manifest.kind), `unknown kind ${manifest.kind}`);
	});

	test(`${name}: package name and folder agree with the id`, () => {
		assert.equal(pkg.name, `@mailflare/${name}`);
		assert.equal(`plugin-${manifest.id}`, name);
	});

	test(`${name}: every exported file exists`, () => {
		for (const target of Object.values(pkg.exports ?? {})) {
			assert.ok(existsSync(join(directory(name), target)), `${target} is missing`);
		}
	});

	test(`${name}: index.ts declares the same id and version as the manifest`, () => {
		const entry = join(directory(name), "src", "index.ts");
		if (!existsSync(entry)) return;
		const source = readFileSync(entry, "utf8");
		const id = source.match(/\bid:\s*"([^"]+)"/)?.[1];
		if (!id) return; // an entry that builds its definition elsewhere
		assert.equal(id, manifest.id);
		const version = source.match(/\bversion:\s*"([^"]+)"/)?.[1];
		if (version) assert.equal(version, pkg.version);
	});

	test(`${name}: requires and uses name plugins in this repo whose version fits the range`, () => {
		const all = { ...(Array.isArray(manifest.requires) ? {} : manifest.requires), ...manifest.uses };
		for (const [id, range] of Object.entries(all)) {
			assert.ok(names.includes(`plugin-${id}`), `${id} is not a plugin here`);
			const major = range.match(/^\^(\d+)\./)?.[1];
			assert.ok(major, `${id} range ${range} is not a ^major range`);
			assert.equal(read(`plugin-${id}`).version.split(".")[0], major, `${id} is ${read(`plugin-${id}`).version}, range ${range}`);
		}
	});
}

test("plugin ids are unique", () => {
	const ids = names.map((name) => read(name).mailflare.id);
	assert.equal(new Set(ids).size, ids.length);
});

test("database drivers: each loads a different library and names the driver the app selects", () => {
	const drivers = names.filter((name) => name.startsWith("plugin-db-") && name !== "plugin-db-d1");
	const seen = new Set();
	for (const name of drivers) {
		const source = readFileSync(join(directory(name), "src", "driver.ts"), "utf8");
		const driver = source.match(/driver:\s*"([^"]+)"/)?.[1];
		assert.ok(driver, `${name} names its driver`);
		assert.ok(!seen.has(driver), `${driver} is declared twice`);
		seen.add(driver);
		assert.match(source, /load:\s*\(\)\s*=>/, `${name} loads lazily`);
		assert.ok(!/^import .* from "(pg|postgres|mysql2|@libsql\/client|@neondatabase\/serverless|@planetscale\/database)"/m.test(source), `${name} must not import its library at the top`);
	}
});
