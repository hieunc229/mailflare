// Packages the user-facing docs for the assistant's search_docs tool; Workers cannot read files.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
// Internal notes, and index pages that only list links.
const skipped = new Set(["README.md", "design-system-audit.md"]);

const pages = ["docs/", "docs/usage/"].flatMap((directory) => readdirSync(new URL(directory, root))
	.filter((name) => name.endsWith(".md") && !skipped.has(name))
	.sort()
	.map((name) => {
		const content = readFileSync(new URL(`${directory}${name}`, root), "utf8").trim();
		return { page: `${directory.slice("docs/".length)}${name.slice(0, -3)}`, title: /^# (.+)$/m.exec(content)?.[1] ?? name, content };
	}));

writeFileSync(new URL("src/lib/agent/docs-bundle.json", root), `${JSON.stringify({ pages })}\n`);
