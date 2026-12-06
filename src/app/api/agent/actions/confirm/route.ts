import { z } from "zod";
import { getEnv } from "@/lib/cloudflare";
import { getCurrentUser } from "@/lib/auth/cookies";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { confirmAgentAction } from "@/lib/agent/actions";
import { temporaryMcpServersSchema } from "@/lib/agent/mcp/schema";

const schema = z.object({ toolMessageId: z.string().min(1), mcpServers: temporaryMcpServersSchema.optional(), always: z.boolean().optional(), deny: z.boolean().optional(), link: z.string().url().max(2_000).regex(/^https?:\/\//i).optional() });

export async function POST(request: Request) {
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
	if (!hasValidSessionMutationOrigin(request)) return Response.json({ error: "Invalid origin" }, { status: 403 });
	const parsed = schema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400 });
	try { return Response.json(await confirmAgentAction(env, user, parsed.data.toolMessageId, { mcpServers: parsed.data.mcpServers, always: parsed.data.always, deny: parsed.data.deny, link: parsed.data.link })); }
	catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Could not approve action" }, { status: 409 }); }
}
