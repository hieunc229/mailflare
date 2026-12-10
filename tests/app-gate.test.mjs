import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { gateSource, ownedRoutes } from "../scripts/gate-app-routes.mjs";
import { validateApps, validateCatalog } from "../scripts/resolve-plugins-utils.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = mkdtempSync(join(root, "tests", ".tmp-app-gate-"));
after(() => rmSync(outDir, { recursive: true, force: true }));
await build({ entryPoints: { availability: join(root, "src/lib/apps/availability-utils.ts") }, outdir: outDir, outExtension: { ".js": ".mjs" }, bundle: true, platform: "node", format: "esm", target: "node22", logLevel: "silent" });
const { isAppOn, visibleApps } = await import(pathToFileURL(join(outDir, "availability.mjs")).href);
const METHOD = /^export (?:async )?function (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/m;

test("every route an app owns goes through its gate", () => {
	const owned = ownedRoutes();
	assert.ok(owned.length > 25, "the five apps own their routes");
	for (const { app, file } of owned) {
		const source = readFileSync(file, "utf8");
		assert.equal(METHOD.test(source), false, `${file} exports an ungated handler`);
		assert.match(source, new RegExp(`appGate\\("${app}", `), `${file} is not gated by ${app}`);
	}
});

test("gating rewrites handlers once and keeps the rest", () => {
	const source = 'import a from "a";\nimport b from "b";\n\nexport async function GET(request: Request) {\n\treturn a(request);\n}\n\nexport async function POST() {\n\treturn b();\n}\n';
	const gated = gateSource(source, "app-x");
	assert.match(gated, /async function getHandler\(request: Request\)/);
	assert.match(gated, /export const GET = appGate\("app-x", getHandler\);/);
	assert.match(gated, /export const POST = appGate\("app-x", postHandler\);/);
	assert.equal((gated.match(/import \{ appGate \}/g) ?? []).length, 1);
	assert.equal(gateSource(gated, "app-x"), null, "running again changes nothing");
});

const catalog = [
	{ id: "app-email", kind: "app", requires: [], app: { href: "/inbox", labelKey: "a", icon: "Inbox", order: 10, routes: [], pages: [] } },
	{ id: "app-calendar", kind: "app", requires: [], app: { href: "/calendar", labelKey: "b", icon: "C", order: 20, account: "calendarEnabled", routes: ["calendar"], pages: [] } },
	{ id: "app-booking", kind: "app", requires: ["app-calendar", "app-email"], app: { href: "/booking", labelKey: "c", icon: "B", order: 30, account: "calendarEnabled", routes: ["booking"], pages: [] } },
	{ id: "app-video-calls", kind: "app", requires: [], defaultEnabled: false },
	{ id: "tracking", kind: "feature", requires: ["app-email"] },
];
const built = new Set(["app-email", "app-calendar", "app-booking", "app-video-calls", "tracking"]);

test("an app is available when built, on, and everything it requires is available", () => {
	const states = new Map();
	assert.equal(isAppOn(catalog, built, states, "app-booking"), true);
	assert.equal(isAppOn(catalog, built, states, "app-video-calls"), false, "a new app arrives off");
	assert.equal(isAppOn(catalog, built, new Map([["app-video-calls", { enabled: true }]]), "app-video-calls"), true);
	assert.equal(isAppOn(catalog, built, new Map([["app-calendar", { enabled: false }]]), "app-booking"), false, "Booking needs Calendar");
	assert.equal(isAppOn(catalog, new Set(["app-email", "app-booking"]), states, "app-booking"), false, "Calendar is not in the build");
	assert.equal(isAppOn(catalog, built, states, "tracking"), false, "only apps");
	assert.equal(isAppOn(catalog, built, states, "nope"), false);
});

test("an account sees the apps that are on and that its own switches allow, in menu order", () => {
	const ids = (account, states = new Map()) => visibleApps(catalog, built, states, account).map((app) => app.id);
	assert.deepEqual(ids({}), ["app-email", "app-calendar", "app-booking"]);
	assert.deepEqual(ids({ calendarEnabled: false }), ["app-email"]);
	assert.deepEqual(ids({ calendarEnabled: true, driveEnabled: false }), ["app-email", "app-calendar", "app-booking"]);
	assert.deepEqual(ids({}, new Map([["app-calendar", { enabled: false }]])), ["app-email"]);
});

test("apps cannot claim the same address or a system route", () => {
	const app = (id, over) => ({ id, kind: "app", requires: [], app: { href: `/${id}`, labelKey: "k", icon: "I", order: 1, routes: [], pages: [], ...over } });
	assert.throws(() => validateApps([app("a", { routes: ["x"] }), app("b", { routes: ["x"] })]), /both claim the route "x"/);
	assert.throws(() => validateApps([app("a", { pages: ["/same"] }), app("b", { pages: ["/same"] })]), /both claim the page "\/same"/);
	assert.throws(() => validateApps([app("a", { routes: ["admin/stuff"] })]), /system route/);
	assert.throws(() => validateApps([app("a", { href: "nope" })]), /href/);
	assert.doesNotThrow(() => validateApps([app("a"), app("b")]));
});

test("the real catalog is valid", () => {
	const real = JSON.parse(readFileSync(join(root, "src/plugins/catalog.json"), "utf8")).available;
	assert.doesNotThrow(() => validateCatalog(real));
	assert.deepEqual(real.filter((plugin) => plugin.kind === "app").map((plugin) => plugin.id).sort(), ["app-booking", "app-calendar", "app-contacts", "app-drive", "app-email", "app-video-calls"]);
});

test("core reaches an app's code only through the generated registry, and every route and screen has a thin entry", () => {
	const walk = (dir) => readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? walk(path) : [path]; });
	for (const file of walk(join(root, "src")).filter((path) => /\.(ts|tsx)$/.test(path) && !path.includes(`${join("src", "plugins")}${"/"}generated`))) {
		assert.doesNotMatch(readFileSync(file, "utf8"), /["']@mailflare\/plugin-app-[a-z-]+(\/[a-z]+)?["']/, `${file} imports an app package`);
	}
	for (const directory of readdirSync(join(root, "packages")).filter((name) => name.startsWith("plugin-app-"))) {
		const routes = join(root, "packages", directory, "src", "routes.ts");
		if (!existsSync(routes)) continue;
		for (const [, key] of readFileSync(routes, "utf8").matchAll(/^\t"?([^":]+)"?: r\d+,|^\t([a-zA-Z]+),$/gm)) {
			if (!key) continue;
			const thin = join(root, "src", "app", "api", key, "route.ts");
			assert.ok(existsSync(thin), `${key} has no entry file in src/app/api`);
			assert.match(readFileSync(thin, "utf8"), /appRoute\(/, `${thin} does not hand over to its app`);
		}
	}
});
