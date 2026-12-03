const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };

/** The text of a Word document's main part: one line per paragraph. */
export function docxXmlToText(xml: string): string {
	return xml
		.replace(/<w:tab\s*\/>/g, "\t")
		.replace(/<w:br\b[^<>]*\/>|<\/w:p>/g, "\n")
		.replace(/<w:instrText\b[^<>]*>[^<]*<\/w:instrText>/g, "")
		.replace(/<[^<>]*>/g, "")
		.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => ENTITIES[name]!)
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}
