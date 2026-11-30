import type { PluginDefinition, PluginRoute, PluginUser } from "@mailflare/plugin-sdk";
import { authenticateApiKey, requireScope } from "@/lib/api/auth";
import { canManageDomains, isPrimaryAdmin } from "@/lib/auth/admin";
import { getClientIp } from "@/lib/auth/client-ip";
import { getCurrentUser } from "@/lib/auth/cookies";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import type { SessionUser } from "@/lib/auth/types";
import { pluginContext } from "./context";
import { findPlugin, isPluginEnabled } from "./host";
import { createRateLimiter, matchRoute } from "./routes-utils";

const DEFAULT_PUBLIC_RATE_LIMIT = 120;
const allow = createRateLimiter();

const failure = (error: string, status: number) => Response.json({ error }, { status });

async function authorize(env: CloudflareEnv, request: Request, route: PluginRoute): Promise<{ user: PluginUser | null } | { error: Response }> {
	let user: SessionUser | null = null;
	const key = await authenticateApiKey(env, request.headers.get("authorization"));
	if (key) {
		if (!requireScope(key.scopes, "plugins")) return { error: failure("This API key lacks the plugins scope", 403) };
		user = key.user as unknown as SessionUser;
		if (!isPrimaryAdmin(user)) return { error: failure("Forbidden", 403) };
	} else {
		user = await getCurrentUser(env, request);
		if (!user) return { error: failure("Unauthorized", 401) };
		if (request.method !== "GET" && request.method !== "HEAD" && !hasValidSessionMutationOrigin(request)) return { error: failure("Invalid origin", 403) };
	}
	if (route.permission === "domains" && !canManageDomains(user)) return { error: failure("Forbidden", 403) };
	if (route.permission === "primary" && !isPrimaryAdmin(user)) return { error: failure("Forbidden", 403) };
	return { user: Object.freeze({ id: user.id, email: user.email, role: user.role }) };
}

/**
 * Serves one plugin route. `fallback` answers for legacy paths that external systems call: they must keep
 * responding even when the plugin is switched off or missing.
 */
export async function dispatchPluginRoute(env: CloudflareEnv, request: Request, pluginId: string, segments: string[], fallback?: () => Response): Promise<Response> {
	const missing = fallback ?? (() => failure("Not found", 404));
	const plugin: PluginDefinition | undefined = findPlugin(pluginId);
	const match = plugin && matchRoute(plugin.routes, request.method, segments);
	if (!plugin || !match || !(await isPluginEnabled(env, plugin.id))) return missing();
	const { route, params } = match;

	let user: PluginUser | null = null;
	if (route.public) {
		const limit = route.rateLimit ?? DEFAULT_PUBLIC_RATE_LIMIT;
		if (!allow(`${plugin.id}:${route.path}:${getClientIp(request) ?? "unknown"}`, limit)) return fallback?.() ?? failure("Too many requests", 429);
	} else {
		const result = await authorize(env, request, route);
		if ("error" in result) return result.error;
		user = result.user;
	}
	try {
		return await route.handler({ request, params, user }, pluginContext(env, plugin));
	} catch (error) {
		console.error(`Plugin ${plugin.id} failed in route ${route.path}`, error);
		return fallback?.() ?? failure("Plugin request failed", 500);
	}
}
