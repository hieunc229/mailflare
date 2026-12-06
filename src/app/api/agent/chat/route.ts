import { z } from "zod";
import { getEnv } from "@/lib/cloudflare";
import { getCurrentUser } from "@/lib/auth/cookies";
import { createAgentChatStream } from "@/lib/agent/chat";
import { allowAgentRequest } from "@/lib/agent/rate-limit";
import { readJsonBody } from "@/lib/http/request";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { agentProviderErrorMessage } from "@/lib/agent/errors";
import { getRequestTimeZone } from "@/lib/time/utils";
import { temporaryMcpServersSchema } from "@/lib/agent/mcp/schema";
import { chatFilesSchema } from "@/lib/agent/file-tools";

const schema = z.object({ mailboxId: z.string().min(1), conversationId: z.string().nullish(), text: z.string().trim().max(4_000).default(""), timeZone: z.string().max(80).optional(), currentMessageId: z.string().max(100).nullish(), mcpServers: temporaryMcpServersSchema.optional(), resume: z.boolean().optional(), files: chatFilesSchema.optional() }).refine((body) => body.resume ? !!body.conversationId : !!body.text);

export async function POST(request: Request) {
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
	if (!hasValidSessionMutationOrigin(request)) return Response.json({ error: "Invalid origin" }, { status: 403 });
	if (!await allowAgentRequest(env, `chat:${user.id}`)) return Response.json({ error: "Rate limit exceeded" }, { status: 429 });
	const raw = await readJsonBody(request, 4_000_000).catch(() => null);
	const parsed = schema.safeParse(raw);
	if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400 });
	try {
		const { conversationId, stream } = await createAgentChatStream({ env, user, mailboxId: parsed.data.mailboxId, origin: "chat" }, parsed.data.text, parsed.data.conversationId ?? undefined, request.signal, getRequestTimeZone(request, user.timeZone), parsed.data.currentMessageId ?? undefined, parsed.data.mcpServers, parsed.data.resume, parsed.data.files);
		return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Conversation-Id": conversationId } });
	} catch (error) {
		return Response.json({ error: agentProviderErrorMessage(error) }, { status: 400 });
	}
}
