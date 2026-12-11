import { getEnv } from "@/lib/cloudflare";
import { requireSessionUser } from "@/lib/api/auth";
import { isPrimaryAdmin } from "@/lib/auth/admin";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { connectorRoute } from "@/lib/mail-connectors/registry";

async function authorize(request: Request, mutation: boolean) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return { env, error: auth.error };
	if (!isPrimaryAdmin(auth.user)) return { env, error: Response.json({ error: "Only the primary administrator can manage the Resend API key" }, { status: 403 }) };
	if (mutation && !hasValidSessionMutationOrigin(request)) return { env, error: Response.json({ error: "Invalid origin" }, { status: 403 }) };
	return { env, error: null };
}

async function handle(request: Request, route: "key.get" | "key.put" | "key.delete") {
	const access = await authorize(request, route !== "key.get");
	if (access.error) return access.error;
	return connectorRoute(access.env, "resend", route, { request });
}

export const GET = (request: Request) => handle(request, "key.get");
export const PUT = (request: Request) => handle(request, "key.put");
export const DELETE = (request: Request) => handle(request, "key.delete");
