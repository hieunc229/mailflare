import { NextResponse } from "next/server";
import { isAppAvailable } from "@/lib/apps/availability";
import { getEnv } from "@/lib/cloudflare";
import { resolveAlias } from "@/lib/plugins/alias";
import { catalog } from "@/lib/plugins/sync";
import { matchAppRoute } from "./app-match-utils";
import { appRoutes } from "./generated-app-routes";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";
type Handler = (request: Request, context: { params: Promise<Record<string, string | string[]>> }) => Response | undefined | Promise<Response | undefined>;

/**
 * The entry a route file in src/app/api exports. The handler lives in the app's package and is chosen at build
 * time (src/plugins/generated-app-routes.ts); a build without that app answers 404, exactly as a switched-off one does.
 */
export function appRoute(app: string, key: string, method: Method): Handler {
	return (request, context) => {
		const handler = (appRoutes[resolveAlias(app)]?.[key] as Record<string, Handler | undefined> | undefined)?.[method];
		if (!handler) return NextResponse.json({ error: "This app is not available" }, { status: 404 });
		return handler(request, context);
	};
}

/** The folders under /api each app owns (`mailflare.app.routes` in its package.json). A handler outside them is never served. */
const claims = Object.fromEntries(catalog.available.filter((plugin) => plugin.app).map((plugin) => [plugin.id, plugin.app?.routes ?? []]));
const keysOf = Object.fromEntries(Object.entries(appRoutes).map(([app, handlers]) => [app, Object.keys(handlers)]));

/**
 * The one API entry every app can use (`src/app/api/[...path]/route.ts`). An address under /api that no file in
 * src/app answers goes to the app whose handler is registered for it (the keys of its `routes` export are the
 * paths below /api; `[id]` values come in as `params`). Gated like every app route: a switched-off app answers 404.
 */
export async function dispatchAppRoute(request: Request, segments: string[]): Promise<Response> {
	const missing = () => NextResponse.json({ error: "Not found" }, { status: 404 });
	const match = matchAppRoute(keysOf, claims, segments);
	if (!match) return missing();
	if (!(await isAppAvailable(getEnv(), match.app))) return NextResponse.json({ error: "This app is not available" }, { status: 404 });
	const handler = (appRoutes[match.app]?.[match.key] as Record<string, Handler | undefined> | undefined)?.[request.method];
	if (!handler) return NextResponse.json({ error: "Method not allowed" }, { status: 405 });
	return (await handler(request, { params: Promise.resolve(match.params) })) ?? missing();
}
