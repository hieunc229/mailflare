import { getEnv } from "@/lib/cloudflare";
import { requireSessionUser } from "@/lib/api/auth";
import { ATTACHMENT_MULTIPART_THRESHOLD_BYTES, getDirectAttachMb, getOutboundAttachmentMaxMb, maxMimeAttachmentRawBytes } from "@/lib/email/attachment-policy";

export async function GET(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	return Response.json({
		maxMb: await getOutboundAttachmentMaxMb(env),
		multipartThresholdBytes: ATTACHMENT_MULTIPART_THRESHOLD_BYTES,
		directMb: await getDirectAttachMb(env),
		mimeBudgetBytes: maxMimeAttachmentRawBytes(await getDirectAttachMb(env)),
	}, { headers: { "Cache-Control": "no-store" } });
}
