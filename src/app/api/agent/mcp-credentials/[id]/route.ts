import { getEnv } from "@/lib/cloudflare";
import { getCurrentUser } from "@/lib/auth/cookies";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { deleteMcpCredential, setMcpAllowedTools } from "@/lib/agent/mcp/service";

type Context = { params: Promise<{ id: string }> };

async function authorize(request: Request) {
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) return { response: Response.json({ error: "Unauthorized" }, { status: 401 }) };
	if (!hasValidSessionMutationOrigin(request)) return { response: Response.json({ error: "Invalid origin" }, { status: 403 }) };
	return { env, user };
}

/** Forgets the "always allow" choices, so every tool that may change something asks again. */
export async function PATCH(request: Request, { params }: Context) {
	const auth = await authorize(request);
	if (auth.response) return auth.response;
	await setMcpAllowedTools(auth.env, auth.user.id, (await params).id, []);
	return Response.json({ ok: true });
}

export async function DELETE(request: Request, { params }: Context) {
	const auth = await authorize(request);
	if (auth.response) return auth.response;
	await deleteMcpCredential(auth.env, auth.user.id, (await params).id);
	return Response.json({ ok: true });
}
