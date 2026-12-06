import { z } from "zod";
import { getEnv } from "@/lib/cloudflare";
import { getCurrentUser } from "@/lib/auth/cookies";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { applyAgentEmailBatch } from "@/lib/agent/email-batch";
import { isBatchAddress, MAX_BATCH_BODY_CHARS, MAX_BATCH_EMAILS } from "@/lib/agent/email-batch-utils";
import { allowAgentRequest } from "@/lib/agent/rate-limit";
import { readJsonBody } from "@/lib/http/request";
import { getRequestLocale } from "@/lib/i18n/server";

const address = z.string().trim().max(320).refine(isBatchAddress, "Invalid email");
const id = z.string().min(1).max(160);
const schema = z.discriminatedUnion("action", [
	z.object({ toolMessageId: id, action: z.literal("check"), recipients: z.array(address).min(1).max(MAX_BATCH_EMAILS) }),
	z.object({ toolMessageId: id, action: z.literal("cancel") }),
	z.object({ toolMessageId: id, action: z.enum(["send", "draft"]), item: z.object({ id, to: address, subject: z.string().trim().min(1).max(500), body: z.string().trim().min(1).max(MAX_BATCH_BODY_CHARS) }) }),
]);

export async function POST(request: Request) {
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
	if (!hasValidSessionMutationOrigin(request)) return Response.json({ error: "Invalid origin" }, { status: 403 });
	if (!await allowAgentRequest(env, `batch:${user.id}`)) return Response.json({ error: "Rate limit exceeded" }, { status: 429 });
	const parsed = schema.safeParse(await readJsonBody(request, 80_000).catch(() => null));
	if (!parsed.success) return Response.json({ error: "Check the address, subject and body." }, { status: 400 });
	try { return Response.json(await applyAgentEmailBatch(env, user, parsed.data, new URL(request.url).origin, await getRequestLocale())); }
	catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Could not process emails" }, { status: 409 }); }
}
