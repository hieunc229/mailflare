/**
 * `fetch` for a URL somebody else chose. The self-hosted Node server installs a version that checks the address it
 * actually connects to (`server/runtime/public-fetch.ts`), closing the gap between the DNS check and the request.
 * Elsewhere this is the platform's `fetch`. Redirects are never followed by the installed version.
 */
export function publicFetch(input: string | URL, init?: RequestInit): Promise<Response> {
	const guarded = (globalThis as { __mailflarePublicFetch?: typeof publicFetch }).__mailflarePublicFetch;
	return guarded ? guarded(input, init) : fetch(input, init);
}
