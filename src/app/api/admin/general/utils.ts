import { z } from "zod";
import { getDb } from "@/db";
import { appSettings } from "@/db/schema";
import { getEnv } from "@/lib/cloudflare";
import { requireSessionUser } from "@/lib/api/auth";
import { isPrimaryAdmin } from "@/lib/auth/admin";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { clampDirectAttachMb, clampOutboundAttachmentMb } from "@/lib/email/attachment-limits";
import { getDirectAttachMb, getOutboundAttachmentCeilingMb, getOutboundAttachmentMaxMb, getSharedFilesSettings } from "@/lib/email/attachment-policy";
import { clampSharedLinkDays, SHARED_NOTICE_MAX_LENGTH } from "@/lib/email/shared-file-notice";
import { locales } from "@/lib/i18n/locales";
import { isNodeRuntime } from "@/lib/runtime";
import { getDriveStorageLimit } from "@/lib/drive/storage";
import { clearDavEnabledCache, getDavSwitches } from "@/lib/dav/settings";
import { isMissingColumnError } from "@/lib/database-errors";
import { getSendAsSettings } from "@/lib/send-as/service";

const GIB = 1024 ** 3;

const schema = z.object({
	outboundAttachmentMaxMb: z.number().int().min(1).optional(),
	/** Encoded message size (MB) up to which files stay attached; larger files go as download cards. */
	outboundDirectAttachMb: z.number().int().min(1).optional(),
	/** Per-user Drive limit in GB; null removes the limit. */
	driveStorageLimitGb: z.number().positive().max(1_000_000).nullable().optional(),
	/** CalDAV calendar sync; off until an administrator turns it on. */
	davEnabled: z.boolean().optional(),
	/** CardDAV contacts sync; off until an administrator turns it on. */
	davContactsEnabled: z.boolean().optional(),
	/** Sentence above the Shared Files cards. */
	sharedFilesNoticeEnabled: z.boolean().optional(),
	/** The administrator's own sentence; empty or null uses the translated default. */
	sharedFilesNoticeText: z.string().max(SHARED_NOTICE_MAX_LENGTH).nullable().optional(),
	/** How long the download links stay valid, 1 to 365 days; 0 means they never expire. */
	sharedFilesLinkDays: z.number().int().min(0).max(365).optional(),
	/** Fixed notice language; null follows the sender's. */
	sharedFilesNoticeLocale: z.string().nullable().optional(),
	sharedFilesCardStyle: z.enum(["card", "links"]).optional(),
	/** Users may add outside addresses to send from. */
	sendAsEnabled: z.boolean().optional(),
});

async function readDavSwitches(env: CloudflareEnv) {
	const switches = await getDavSwitches(env);
	return { davEnabled: switches.calendar, davContactsEnabled: switches.contacts };
}

async function readSettings(env: CloudflareEnv) {
	const limit = await getDriveStorageLimit(env);
	clearDavEnabledCache();
	const shared = await getSharedFilesSettings(env);
	return { ...shared, outboundAttachmentMaxMb: await getOutboundAttachmentMaxMb(env), outboundDirectAttachMb: await getDirectAttachMb(env), outboundAttachmentCeilingMb: getOutboundAttachmentCeilingMb(env), driveStorageLimitGb: limit === null ? null : Math.round((limit / GIB) * 100) / 100, ...(await readDavSwitches(env)), sendAs: await getSendAsSettings(env) };
}

export async function GET(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	if (!isPrimaryAdmin(auth.user)) return Response.json({ error: "Forbidden" }, { status: 403 });
	return Response.json(await readSettings(env), { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	if (!isPrimaryAdmin(auth.user)) return Response.json({ error: "Forbidden" }, { status: 403 });
	if (!hasValidSessionMutationOrigin(request)) return Response.json({ error: "Invalid origin" }, { status: 403 });
	const parsed = schema.safeParse(await request.json().catch(() => null));
	const data = parsed.success ? parsed.data : null;
	if (!data || Object.values(data).every((value) => value === undefined)) return Response.json({ error: `Enter a valid attachment limit (1 to ${getOutboundAttachmentCeilingMb(env)} MB), Drive storage limit, Shared Files setting or calendar and contacts sync setting` }, { status: 400 });
	const values: Partial<typeof appSettings.$inferInsert> = { updatedAt: new Date() };
	if (data.outboundAttachmentMaxMb !== undefined) values.outboundAttachmentMaxMb = clampOutboundAttachmentMb(data.outboundAttachmentMaxMb, isNodeRuntime(env));
	if (data.outboundDirectAttachMb !== undefined) values.outboundDirectAttachMb = clampDirectAttachMb(data.outboundDirectAttachMb);
	if (data.driveStorageLimitGb !== undefined) values.driveStorageLimitBytes = data.driveStorageLimitGb === null ? null : Math.round(data.driveStorageLimitGb * GIB);
	if (data.davEnabled !== undefined) values.davEnabled = data.davEnabled;
	if (data.davContactsEnabled !== undefined) values.davContactsEnabled = data.davContactsEnabled;
	if (data.sharedFilesNoticeEnabled !== undefined) values.sharedFilesNoticeEnabled = data.sharedFilesNoticeEnabled;
	// An empty box means "use the translated default", stored as null.
	if (data.sharedFilesNoticeText !== undefined) values.sharedFilesNoticeText = data.sharedFilesNoticeText?.trim().slice(0, SHARED_NOTICE_MAX_LENGTH) || null;
	if (data.sharedFilesLinkDays !== undefined) values.sharedFilesLinkDays = clampSharedLinkDays(data.sharedFilesLinkDays);
	// Only a registered catalog is a usable fixed language; anything else follows the sender's.
	if (data.sharedFilesNoticeLocale !== undefined) values.sharedFilesNoticeLocale = data.sharedFilesNoticeLocale && Object.hasOwn(locales, data.sharedFilesNoticeLocale) ? data.sharedFilesNoticeLocale : null;
	if (data.sharedFilesCardStyle !== undefined) values.sharedFilesCardStyle = data.sharedFilesCardStyle;
	if (data.sendAsEnabled !== undefined) values.sendAsEnabled = data.sendAsEnabled;
	try {
		await getDb(env).insert(appSettings).values({ id: "default", ...values }).onConflictDoUpdate({ target: appSettings.id, set: values });
	} catch (error) {
		if (!isMissingColumnError(error)) throw error;
		return Response.json({ error: "Apply pending database migrations first." }, { status: 500 });
	}
	return Response.json(await readSettings(env), { headers: { "Cache-Control": "no-store" } });
}
