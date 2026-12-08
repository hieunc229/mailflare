const ascii = (bytes: Uint8Array, start: number, length: number) => String.fromCharCode(...bytes.slice(start, start + length));
const startsWith = (bytes: Uint8Array, signature: number[]) => signature.every((value, index) => bytes[index] === value);

/** The type the first bytes of a file say it is, or null when they do not match a format we know. */
export function typeFromBytes(bytes: Uint8Array): string | null {
	if (ascii(bytes, 0, 5) === "%PDF-") return "application/pdf";
	if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) return "image/png";
	if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
	if (ascii(bytes, 0, 4) === "GIF8") return "image/gif";
	if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return "image/webp";
	if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WAVE") return "audio/wav";
	if (ascii(bytes, 4, 4) === "ftyp") {
		const brand = ascii(bytes, 8, 4);
		if (brand === "qt  ") return "video/quicktime";
		if (brand === "M4A ") return "audio/mp4";
		if (["heic", "heix", "mif1", "msf1"].includes(brand)) return "image/heic";
		return "video/mp4";
	}
	if (startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])) return "video/webm";
	if (ascii(bytes, 0, 3) === "ID3" || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) return "audio/mpeg";
	if (ascii(bytes, 0, 4) === "OggS") return "application/ogg";
	if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) return "application/zip";
	if (startsWith(bytes, [0x1f, 0x8b])) return "application/gzip";
	if (startsWith(bytes, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return "application/x-7z-compressed";
	if (ascii(bytes, 0, 6) === "Rar!\x1a\x07") return "application/vnd.rar";
	if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return "application/x-ole-storage";
	if (ascii(bytes, 0, 2) === "MZ") return "application/x-msdownload";
	if (ascii(bytes, 0, 15) === "SQLite format 3") return "application/vnd.sqlite3";
	if (bytes.length > 0 && !bytes.includes(0)) return "text/plain";
	return null;
}

/** Containers whose first bytes cannot tell a Word file from a ZIP, or a CSV from plain text; the declared type is the finer answer. */
const CONTAINER_TYPES = new Set(["application/zip", "application/x-ole-storage", "text/plain"]);

/**
 * The real type of a file, read from its first bytes, so a renamed file shows what it is. The browser's own `file.type`
 * comes from the file name, so it is used only when the bytes are a generic container the name can narrow (an
 * .xlsx is a ZIP) or when the bytes match nothing we know.
 */
export async function sniffMimeType(file: File): Promise<string> {
	const declared = file.type || "";
	try {
		const bytes = new Uint8Array(await file.slice(0, 512).arrayBuffer());
		const sniffed = typeFromBytes(bytes);
		if (!sniffed) return declared || "application/octet-stream";
		if (CONTAINER_TYPES.has(sniffed) && declared && declared !== "application/octet-stream") {
			if (sniffed === "text/plain" ? declared.startsWith("text/") || declared.includes("json") || declared.includes("xml") : true) return declared;
		}
		return sniffed;
	} catch {
		return declared || "application/octet-stream";
	}
}
