/** Pure rules of the meetings service (implementations/APP-PLUGINS.md, "Calendar -> Video Calls"). */

export const MEETING_REQUEST_ID = /^[A-Za-z0-9_-]{8,100}$/;

export class MeetingError extends Error {
	constructor(message: string, readonly code: "unavailable" | "no_provider" | "bad_request" | "provider_failed") {
		super(message);
	}
}

/** The line added to an event's description. The event's own location stays as it is. */
export function joinLine(url: string): string {
	return `Video call: ${url}`;
}

/** Adds the join line once; repeating it, or an edited description that already has the URL, changes nothing. */
export function withJoinLine(description: string, url: string): string {
	if (description.includes(url)) return description;
	const line = joinLine(url);
	return description.trim() ? `${description.trimEnd()}\n\n${line}` : line;
}

/** Removes the line `withJoinLine` added, for a cancelled meeting. */
export function withoutJoinLine(description: string, url: string): string {
	return description.replace(`\n\n${joinLine(url)}`, "").replace(joinLine(url), "").trim();
}

/** Only hosts a provider declared are reachable from it. */
export function allowedFetch(allowedHosts: readonly string[] | undefined, fetcher: typeof fetch): typeof fetch {
	const allowed = (allowedHosts ?? []).map((host) => host.toLowerCase());
	return ((input: RequestInfo | URL, init?: RequestInit) => {
		const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
		const host = url.hostname.toLowerCase();
		if (url.protocol !== "https:" || !allowed.some((entry) => (entry.startsWith("*.") ? host.endsWith(entry.slice(1)) : host === entry))) {
			throw new MeetingError(`The video provider may not reach ${host}`, "provider_failed");
		}
		return fetcher(input, init);
	}) as typeof fetch;
}

/** The provider an admin chose, when it is in the build. */
export function chosenProvider<P extends { provider: string }>(providers: P[], chosen: string | null | undefined): P | null {
	return providers.find((provider) => provider.provider === chosen) ?? null;
}
