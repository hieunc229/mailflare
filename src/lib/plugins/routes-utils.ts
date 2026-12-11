import type { PluginRoute } from "@mailflare/plugin-sdk";

export type RouteMatch = { route: PluginRoute; params: Record<string, string> };

function matchPath(pattern: string, segments: string[]): Record<string, string> | null {
	const parts = pattern.split("/").filter(Boolean);
	if (parts.length !== segments.length) return null;
	const params: Record<string, string> = {};
	for (const [index, part] of parts.entries()) {
		if (part.startsWith(":")) params[part.slice(1)] = segments[index];
		else if (part !== segments[index]) return null;
	}
	return params;
}

export function matchRoute(routes: PluginRoute[] | undefined, method: string, segments: string[]): RouteMatch | null {
	for (const route of routes ?? []) {
		// HEAD is answered like GET, as route handlers do elsewhere.
		if (route.method !== method && !(method === "HEAD" && route.method === "GET")) continue;
		const params = matchPath(route.path, segments);
		if (params) return { route, params };
	}
	return null;
}

const WINDOW_MS = 60_000;
const MAX_TRACKED_KEYS = 10_000;

/** A fixed-window counter held per process or isolate: enough to blunt floods on public plugin routes. */
export function createRateLimiter(now: () => number = Date.now) {
	const windows = new Map<string, { start: number; count: number }>();
	return (key: string, limit: number): boolean => {
		const time = now();
		const entry = windows.get(key);
		if (!entry || time - entry.start >= WINDOW_MS) {
			if (windows.size >= MAX_TRACKED_KEYS) windows.clear();
			windows.set(key, { start: time, count: 1 });
			return true;
		}
		entry.count += 1;
		return entry.count <= limit;
	};
}
