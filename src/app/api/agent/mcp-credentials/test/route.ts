import { z } from "zod";
import { getEnv } from "@/lib/cloudflare";
import { getCurrentUser } from "@/lib/auth/cookies";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { readJsonBody } from "@/lib/http/request";
import { allowAgentRequest } from "@/lib/agent/rate-limit";
import { openMcpConnection } from "@/lib/agent/mcp/client";
import { mcpServerDraftSchema } from "@/lib/agent/mcp/schema";
import { withStoredMcpSecret } from "@/lib/agent/mcp/service";

const schema = z.object({ server: mcpServerDraftSchema, id: z.string().max(100).optional() });

/** Connects with the given details, saved or not, and lists what the server offers. */
export async function POST(request: Request) {
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
	if (!hasValidSessionMutationOrigin(request)) return Response.json({ error: "Invalid origin" }, { status: 403 });
	if (!await allowAgentRequest(env, `mcp-test:${user.id}`)) return Response.json({ error: "Rate limit exceeded" }, { status: 429 });
	const parsed = schema.safeParse(await readJsonBody(request, 10_000).catch(() => null));
	if (!parsed.success) return Response.json({ error: "Check the name, address and token" }, { status: 400 });
	try {
		const server = await withStoredMcpSecret(env, user.id, parsed.data.id, parsed.data.server);
		const tools = await openMcpConnection(server).listTools();
		return Response.json({ tools: tools.map((tool) => tool.name) });
	} catch (error) {
		return Response.json({ error: error instanceof Error ? error.message : "Could not reach the MCP server" }, { status: 502 });
	}
}
