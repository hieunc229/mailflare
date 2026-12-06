import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { appSettings } from "@/db/schema";

import { isNodeRuntime } from "@/lib/runtime";
import { isMissingColumnError } from "@/lib/database-errors";
import { clampSharedLinkDays, DEFAULT_SHARED_LINK_DAYS } from "./shared-file-notice";
import { DEFAULT_DIRECT_ATTACH_MB, DEFAULT_OUTBOUND_ATTACHMENT_MAX_MB, clampDirectAttachMb, resolveOutboundAttachmentMb, outboundAttachmentCeilingMb } from "./attachment-limits";

export { ATTACHMENT_MULTIPART_THRESHOLD_BYTES, DEFAULT_DIRECT_ATTACH_MB, DEFAULT_OUTBOUND_ATTACHMENT_MAX_MB, maxMimeAttachmentRawBytes } from "./attachment-limits";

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

/**
 * Encoded message size (MB) up to which files stay attached; the administrator sets it (20 MB by default). A database
 * without the migration yet gives the default, so a send never fails on it.
 */
export async function getDirectAttachMb(env: CloudflareEnv): Promise<number> {
	try {
		const [settings] = await getDb(env)
			.select({ mb: appSettings.outboundDirectAttachMb })
			.from(appSettings)
			.where(eq(appSettings.id, "default"))
			.limit(1);
		return clampDirectAttachMb(settings?.mb ?? DEFAULT_DIRECT_ATTACH_MB);
	} catch (error) {
		if (isMissingColumnError(error)) return DEFAULT_DIRECT_ATTACH_MB;
		throw error;
	}
}

export type SharedFilesSettings = {
	sharedFilesNoticeEnabled: boolean;
	sharedFilesNoticeText: string | null;
	sharedFilesLinkDays: number;
	sharedFilesNoticeLocale: string | null;
	sharedFilesCardStyle: "card" | "links";
};

const SHARED_FILES_DEFAULTS: SharedFilesSettings = {
	sharedFilesNoticeEnabled: false,
	sharedFilesNoticeText: null,
	sharedFilesLinkDays: DEFAULT_SHARED_LINK_DAYS,
	sharedFilesNoticeLocale: null,
	sharedFilesCardStyle: "card",
};

/**
 * The Shared Files settings, clamped every time they are used. A missing row or a database whose migration has not
 * run yet gives the defaults, so a send never fails on them; any other database error is thrown.
 */
export async function getSharedFilesSettings(env: CloudflareEnv): Promise<SharedFilesSettings> {
	try {
		const [settings] = await getDb(env)
			.select({
				sharedFilesNoticeEnabled: appSettings.sharedFilesNoticeEnabled,
				sharedFilesNoticeText: appSettings.sharedFilesNoticeText,
				sharedFilesLinkDays: appSettings.sharedFilesLinkDays,
				sharedFilesNoticeLocale: appSettings.sharedFilesNoticeLocale,
				sharedFilesCardStyle: appSettings.sharedFilesCardStyle,
			})
			.from(appSettings)
			.where(eq(appSettings.id, "default"))
			.limit(1);
		if (!settings) return SHARED_FILES_DEFAULTS;
		const text = typeof settings.sharedFilesNoticeText === "string" ? settings.sharedFilesNoticeText.trim().slice(0, 500) : "";
		const locale = typeof settings.sharedFilesNoticeLocale === "string" && settings.sharedFilesNoticeLocale.trim() ? settings.sharedFilesNoticeLocale.trim() : null;
		return {
			sharedFilesNoticeEnabled: settings.sharedFilesNoticeEnabled === true,
			sharedFilesNoticeText: text || null,
			sharedFilesLinkDays: clampSharedLinkDays(settings.sharedFilesLinkDays),
			sharedFilesNoticeLocale: locale,
			sharedFilesCardStyle: settings.sharedFilesCardStyle === "links" ? "links" : "card",
		};
	} catch (error) {
		if (isMissingColumnError(error)) return SHARED_FILES_DEFAULTS;
		throw error;
	}
}
