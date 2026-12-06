import { z } from "zod";
import { getEnv } from "@/lib/cloudflare";
import { getCurrentUser } from "@/lib/auth/cookies";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { readJsonBody } from "@/lib/http/request";
import { mcpServerDraftSchema } from "@/lib/agent/mcp/schema";
import { listMcpCredentials, McpPlaintextSecretError, saveMcpCredential } from "@/lib/agent/mcp/service";
import { isMissingTableError } from "@/lib/database-errors";

const schema = z.object({ server: mcpServerDraftSchema, allowPlaintext: z.boolean().default(false), id: z.string().max(100).optional() });

export async function GET(request: Request) {
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
	return Response.json(await listMcpCredentials(env, user.id), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
	if (!hasValidSessionMutationOrigin(request)) return Response.json({ error: "Invalid origin" }, { status: 403 });
	const parsed = schema.safeParse(await readJsonBody(request, 10_000).catch(() => null));
	if (!parsed.success) return Response.json({ error: "Check the name, address and token" }, { status: 400 });
	try {
		return Response.json({ id: await saveMcpCredential(env, user.id, parsed.data.server, parsed.data.allowPlaintext, parsed.data.id) });
	} catch (error) {
		if (error instanceof McpPlaintextSecretError) return Response.json({ error: error.message, code: "PLAINTEXT_SECRET" }, { status: 409 });
		if (isMissingTableError(error)) return Response.json({ error: "Apply pending database migrations first" }, { status: 503 });
		return Response.json({ error: error instanceof Error ? error.message : "Could not save the MCP server" }, { status: 400 });
	}
}
