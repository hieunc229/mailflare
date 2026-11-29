import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { appSettings } from "@/db/schema";

import { isNodeRuntime } from "@/lib/runtime";
import { DEFAULT_OUTBOUND_ATTACHMENT_MAX_MB, resolveOutboundAttachmentMb, outboundAttachmentCeilingMb } from "./attachment-limits";

export { ATTACHMENT_MULTIPART_THRESHOLD_BYTES, DEFAULT_OUTBOUND_ATTACHMENT_MAX_MB, MAX_MIME_ATTACHMENT_RAW_BYTES } from "./attachment-limits";

/** This runtime's ceiling for the administrator's limit (100 MB on both Workers and Node/Docker). */
export function getOutboundAttachmentCeilingMb(env: CloudflareEnv): number {
	return outboundAttachmentCeilingMb(isNodeRuntime(env));
}

/** The administrator's limit, clamped to the runtime's ceiling every time it is used. */
export async function getOutboundAttachmentMaxMb(env: CloudflareEnv): Promise<number> {
	const [settings] = await getDb(env)
		.select({ maxMb: appSettings.outboundAttachmentMaxMb })
		.from(appSettings)
		.where(eq(appSettings.id, "default"))
		.limit(1);
	return resolveOutboundAttachmentMb(settings?.maxMb ?? DEFAULT_OUTBOUND_ATTACHMENT_MAX_MB, isNodeRuntime(env));
}
