import { NextResponse } from "next/server";
import { appRoutes } from "./generated-app-routes";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";
type Handler = (request: Request, context: { params: Promise<Record<string, string | string[]>> }) => Response | undefined | Promise<Response | undefined>;

/**
 * The entry a route file in src/app/api exports. The handler lives in the app's package and is chosen at build
 * time (src/plugins/generated-app-routes.ts); a build without that app answers 404, exactly as a switched-off one does.
 */
export function appRoute(app: string, key: string, method: Method): Handler {
	return (request, context) => {
		const handler = (appRoutes[app]?.[key] as Record<string, Handler | undefined> | undefined)?.[method];
		if (!handler) return NextResponse.json({ error: "This app is not available" }, { status: 404 });
		return handler(request, context);
	};
}
