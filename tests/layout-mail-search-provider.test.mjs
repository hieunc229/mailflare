import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { pluginDirectories } from "../scripts/plugin-dirs.mjs";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const components = join(root, "src/components");
const app = join(root, "src/app");

// NavItem calls useMailSearch(), which previously threw outside MailSearchProvider. Every
// sidebar built from NavItem therefore needs the provider above it in its layout.
// Components live in src/components or, when only one app uses them, in that app's package (src/system/components).
const componentDirs = [components, ...[...pluginDirectories(root)].filter(([id]) => id.startsWith("app-")).map(([, directory]) => join(directory, "src", "system", "components"))].filter((dir) => { try { readdirSync(dir); return true; } catch { return false; } });
const navComponents = componentDirs.flatMap((dir) => readdirSync(dir).filter((file) => file.endsWith(".tsx")).map((file) => readFileSync(join(dir, file), "utf8")))
	.filter((source) => /import\s*\{[^}]*\bNavItem\b[^}]*\}\s*from\s*"(?:\.\/|[^"]*\/)components-nav"/.test(source))
	.flatMap((source) => [...source.matchAll(/export function (\w+)/g)].map((match) => match[1]));

// Route group layouts live in src/app, or in an app's package (packages/plugin-app-*/src/pages).
const groupRoots = [app, ...[...pluginDirectories(root)].filter(([id]) => id.startsWith("app-")).map(([, directory]) => join(directory, "src", "pages"))].filter((dir) => { try { readdirSync(dir); return true; } catch { return false; } });
const layouts = groupRoots.flatMap((dir) => readdirSync(dir, { withFileTypes: true })
	.filter((entry) => entry.isDirectory() && /^\(.+\)$/.test(entry.name))
	.map((entry) => join(dir, entry.name, "layout.tsx")))
	.flatMap((path) => {
		try {
			return [{ path, source: readFileSync(path, "utf8") }];
		} catch {
			return [];
		}
	});

test("NavItem-based sidebars are found", () => {
	assert.ok(navComponents.includes("AdminNav"), `AdminNav not detected in ${navComponents.join(", ")}`);
	assert.ok(navComponents.includes("DashboardNav"), `DashboardNav not detected in ${navComponents.join(", ")}`);
});

test("every route group layout that renders a NavItem sidebar mounts MailSearchProvider around it", () => {
	let checked = 0;
	for (const { path, source } of layouts) {
		for (const nav of navComponents) {
			const navAt = source.indexOf(`<${nav}`);
			if (navAt === -1) continue;
			checked++;
			const name = path.slice(root.length);
			const openAt = source.indexOf("<MailSearchProvider>");
			const closeAt = source.indexOf("</MailSearchProvider>");
			assert.ok(openAt !== -1 && closeAt !== -1, `${name} renders <${nav}> without MailSearchProvider`);
			assert.ok(openAt < navAt && navAt < closeAt, `${name} renders <${nav}> outside MailSearchProvider`);
		}
	}
	assert.ok(checked >= 2, `expected the admin and dashboard layouts, checked ${checked}`);
});

const tempDirectory = mkdtempSync(join(root, "node_modules", "mailflare-mail-search-test-"));

await build({
	stdin: {
		contents: `
			import { createElement } from "react";
			import { renderToStaticMarkup } from "react-dom/server";
			import { useMailSearch, MailSearchProvider } from "./src/components/mail-search/mail-search-context.tsx";

			export function renderOutside() {
				let captured;
				function Consumer() {
					captured = useMailSearch();
					return createElement("div", null, captured.query);
				}
				const html = renderToStaticMarkup(createElement(Consumer));
				return { captured, html };
			}

			export function renderInside() {
				let captured;
				function Consumer() {
					captured = useMailSearch();
					return createElement("div", null, captured.query);
				}
				const html = renderToStaticMarkup(createElement(MailSearchProvider, null, createElement(Consumer)));
				return { captured, html };
			}
		`,
		resolveDir: root,
		sourcefile: "mail-search-test-entry.tsx",
		loader: "tsx",
	},
	outfile: join(tempDirectory, "entry.mjs"),
	bundle: true,
	platform: "node",
	format: "esm",
	target: "node22",
	tsconfig: join(root, "tsconfig.json"),
	packages: "external",
	logLevel: "silent",
});

const { renderOutside, renderInside } = await import(pathToFileURL(join(tempDirectory, "entry.mjs")).href);
// Removed here, not in after(): a top-level after() can run once the synchronous tests above finish, before this import.
rmSync(tempDirectory, { recursive: true, force: true });

test("useMailSearch provides safe fallback outside of provider", () => {
	const { captured } = renderOutside();
	assert.equal(captured.query, "");
	assert.doesNotThrow(() => captured.setQuery("test"));
});

test("useMailSearch functions inside MailSearchProvider", () => {
	const { captured } = renderInside();
	assert.equal(captured.query, "");
});

