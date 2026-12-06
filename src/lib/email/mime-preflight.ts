/**
 * Cheap, linear raw-byte scan that rejects MIME shapes known to make the parser burn CPU or
 * memory (header floods, thousands of parts, endless nested message/rfc822, line floods in text parts).
 * Runs before any decode, so a hostile message costs one pass over the bytes.
 */
export const MIME_LIMITS = {
	maxHeaderBytes: 64 * 1024,
	// postal-mime 4 sums header bytes over every part (at least 64 per line); the top-level header is capped by maxHeaderBytes above.
	maxParsedHeaderBytes: 2 * 1024 * 1024,
	maxBoundaryLines: 1_000,
	maxNestedMessages: 20,
	// Lines outside base64 parts: postal-mime spends memory per line there, so 262k lines of
	// any length exhaust a 128 MB heap. Base64 attachment lines are chunked and stay cheap.
	maxTextLines: 40_000,
	maxNestingDepth: 20,
	maxDeclaredBoundaries: 200,
	// Lines of one part's header block that stay free; a "header block" longer than this counts as text.
	maxFreePartHeaderLines: 1_000,
} as const;

const NEWLINE = 10;
const CARRIAGE_RETURN = 13;
const DASH = 45;
const MESSAGE_RFC822 = "message/rfc822";

function startsWithAscii(bytes: Uint8Array, start: number, end: number, prefix: string): boolean {
	if (end - start < prefix.length) return false;
	for (let i = 0; i < prefix.length; i++) {
		if ((bytes[start + i] | 0x20) !== prefix.charCodeAt(i)) return false;
	}
	return true;
}

function lineContainsAscii(bytes: Uint8Array, start: number, end: number, needle: string): boolean {
	const limit = Math.min(end, start + 256) - needle.length;
	for (let i = start; i <= limit; i++) {
		let matched = true;
		for (let j = 0; j < needle.length; j++) {
			if ((bytes[i + j] | 0x20) !== needle.charCodeAt(j)) {
				matched = false;
				break;
			}
		}
		if (matched) return true;
	}
	return false;
}

function asciiLine(bytes: Uint8Array, start: number, end: number): string {
	return String.fromCharCode(...bytes.subarray(start, Math.min(end, start + 1024)));
}

/** The delimiter a `multipart/*` Content-Type declares, as `--boundary`. */
function declaredDelimiter(contentType: string): string | null {
	if (!/^content-type:\s*multipart\//i.test(contentType)) return null;
	const match = contentType.match(/;\s*boundary\s*=\s*(?:"([^"]+)"|([^\s;"]+))/i);
	const boundary = match?.[1] ?? match?.[2];
	return boundary ? `--${boundary}` : null;
}

export function mimePreflightReason(raw: ArrayBuffer | Uint8Array): string | null {
	const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
	let boundaryLines = 0;
	let nestedMessages = 0;
	let textLines = 0;
	let headerEnded = false;
	// Tracks the current part's header block and transfer encoding to tell base64 from text lines.
	let inPartHeaders = true;
	let partIsBase64 = false;
	let partHeaderLines = 0;
	// Only lines matching a declared boundary start a new part: any other "--" line is body text.
	const delimiters: string[] = [];
	let contentType: string | null = null;
	// The current part is an attached message, so another header block follows its own.
	let attachedMessage = false;

	let lineStart = 0;
	while (lineStart < bytes.length) {
		let lineEnd = bytes.indexOf(NEWLINE, lineStart);
		if (lineEnd === -1) lineEnd = bytes.length;
		let contentEnd = lineEnd;
		if (contentEnd > lineStart && bytes[contentEnd - 1] === CARRIAGE_RETURN) contentEnd--;

		const isBoundary = contentEnd - lineStart > 2 && bytes[lineStart] === DASH && bytes[lineStart + 1] === DASH
			&& delimiters.some((delimiter) => asciiLine(bytes, lineStart, Math.min(contentEnd, lineStart + delimiter.length)) === delimiter);
		const continuation = bytes[lineStart] === 32 || bytes[lineStart] === 9;
		if (contentType !== null && continuation && contentEnd > lineStart && contentType.length < 4096) {
			contentType += asciiLine(bytes, lineStart, contentEnd);
		} else if (contentType !== null) {
			const delimiter = declaredDelimiter(contentType);
			if (delimiter) {
				if (delimiters.length >= MIME_LIMITS.maxDeclaredBoundaries) return "Message rejected: too many MIME parts.";
				delimiters.push(delimiter);
			}
			attachedMessage = contentType.toLowerCase().includes(MESSAGE_RFC822);
			contentType = null;
		}
		if (inPartHeaders && startsWithAscii(bytes, lineStart, contentEnd, "content-type:")) contentType = asciiLine(bytes, lineStart, contentEnd);
		if (contentEnd === lineStart) {
			headerEnded = true;
			inPartHeaders = attachedMessage && !partIsBase64;
			if (inPartHeaders) partHeaderLines = 0;
			attachedMessage = false;
		} else if (!headerEnded && lineEnd > MIME_LIMITS.maxHeaderBytes) {
			return "Message rejected: header block exceeds 64 KiB.";
		} else if (isBoundary) {
			if (++boundaryLines > MIME_LIMITS.maxBoundaryLines) {
				return "Message rejected: too many MIME parts.";
			}
			inPartHeaders = true;
			partIsBase64 = false;
			partHeaderLines = 0;
			attachedMessage = false;
			lineStart = lineEnd + 1;
			continue;
		} else {
			// Not limited to part headers: a nested message restarts its own header block.
			if (startsWithAscii(bytes, lineStart, contentEnd, "content-type:") && lineContainsAscii(bytes, lineStart, contentEnd, MESSAGE_RFC822)) {
				if (++nestedMessages > MIME_LIMITS.maxNestedMessages) {
					return "Message rejected: too many nested messages.";
				}
			}
			if (inPartHeaders && startsWithAscii(bytes, lineStart, contentEnd, "content-transfer-encoding:") && /^content-transfer-encoding:\s*base64\s*$/i.test(asciiLine(bytes, lineStart, contentEnd))) {
				partIsBase64 = true;
			}
		}
		const countsAsText = inPartHeaders ? headerEnded && ++partHeaderLines > MIME_LIMITS.maxFreePartHeaderLines : !partIsBase64;
		if (countsAsText && ++textLines > MIME_LIMITS.maxTextLines) {
			return "Message rejected: malformed MIME structure (too many lines).";
		}
		lineStart = lineEnd + 1;
	}
	return null;
}
