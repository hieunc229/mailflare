/** An exact title wins over a partial one, ignoring case. */
export function findTemplate<T extends { title: string | null }>(templates: T[], title: string): T | undefined {
	const wanted = title.trim().toLowerCase();
	return templates.find((item) => item.title?.toLowerCase() === wanted) ?? templates.find((item) => item.title?.toLowerCase().includes(wanted));
}

/** Keeps each link's address, which would otherwise be lost with the markup. */
export function linksAsText(html: string): string {
	return html.replace(/<a\s[^<>]*?href=["']([^"'<>]+)["'][^<>]*>([^<]*(?:<(?!\/a>)[^<]*)*)<\/a>/gi, "$2 ($1)");
}
