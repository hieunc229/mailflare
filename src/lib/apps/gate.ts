import { getEnv } from "@/lib/cloudflare";
import { isAppAvailable } from "./availability";

/**
 * Wraps a route handler of an app. When the app is not in the build, is switched off, or lacks a required app, the
 * route answers 404 as if it did not exist. Every handler of a route owned by an app goes through this
 * (`mailflare.app.routes` in the app's package.json; tests/app-gate.test.mjs checks none is missed).
 */
export function appGate<Handler extends (...args: never[]) => Response | undefined | Promise<Response | undefined>>(appId: string, handler: Handler): Handler {
	const gated = async (...args: Parameters<Handler>): Promise<Response | undefined> => {
		if (!(await isAppAvailable(getEnv(), appId))) return Response.json({ error: "This app is not available" }, { status: 404 });
		return handler(...args);
	};
	return gated as unknown as Handler;
}
