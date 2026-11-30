/** Transparent 1x1 GIF. Pixel addresses in mail already sent must keep answering, plugin or not. */
const GIF = Uint8Array.from(atob("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"), (char) => char.charCodeAt(0));

export function pixelFallback(): Response {
	return new Response(GIF, { headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, no-cache, must-revalidate, private, max-age=0", "X-Content-Type-Options": "nosniff" } });
}
