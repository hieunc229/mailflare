import type { DocsPage, DocsSection } from "./docs-tool-types";

// Tool results are stored trimmed to 12,000 characters, so one answer stays well below that.
export const DOCS_RESULT_CHARS = 8_000;
const MAX_SECTIONS = 5;
const STOP_WORDS = new Set(["a", "an", "and", "are", "be", "can", "do", "does", "for", "how", "in", "is", "it", "my", "of", "on", "or", "the", "to", "use", "what", "where", "with", "mailflare"]);

export function docsSections(pages: DocsPage[]): DocsSection[] {
	return pages.flatMap(({ page, title, content }) => content.split(/^(?=## )/m).map((part) => ({
		page, title, heading: /^## (.+)$/m.exec(part)?.[1] ?? title, content: part.trim(),
	})));
}

export function docsQueryTerms(query: string): string[] {
	const words = query.toLowerCase().match(/[a-z0-9]+/g) ?? [];
	// Plurals and verb forms still match: "aliases" finds "alias", "signing" finds "sign".
	return [...new Set(words.filter((word) => word.length > 1 && !STOP_WORDS.has(word)).map((word) => word.length > 4 ? word.replace(/(ing|es|ed|s)$/, "") : word))];
}

function scoreSection(section: DocsSection, terms: string[]): number {
	const heading = `${section.title} ${section.heading} ${section.page}`.toLowerCase();
	const body = section.content.toLowerCase();
	let score = 0;
	let matched = 0;
	for (const term of terms) {
		const inHeading = heading.includes(term);
		const count = Math.min(body.split(term).length - 1, 3);
		if (inHeading || count) matched += 1;
		score += (inHeading ? 5 : 0) + count;
	}
	// Covering more of the question beats repeating one word; how-to guides beat references on a tie.
	return score * matched * (section.page.startsWith("usage/") ? 1.5 : 1);
}

export function searchDocsSections(sections: DocsSection[], query: string): DocsSection[] {
	const terms = docsQueryTerms(query);
	const ranked = sections.map((section) => ({ section, score: scoreSection(section, terms) }))
		.filter((item) => item.score > 0)
		.sort((a, b) => b.score - a.score)
		.slice(0, MAX_SECTIONS);
	const found: DocsSection[] = [];
	let remaining = DOCS_RESULT_CHARS;
	for (const { section } of ranked) {
		if (remaining < 500) break;
		const content = section.content.slice(0, remaining);
		found.push({ ...section, content });
		remaining -= content.length;
	}
	return found;
}
