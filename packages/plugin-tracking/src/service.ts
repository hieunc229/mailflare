import { isMissingTableError, type PluginContext } from "@mailflare/plugin-sdk";
import { classifyOpen, createTrackingToken, isDuplicateOpen, MAX_STORED_OPENS } from "./pixel-utils";
import type { MessageTrackingSummary } from "./types";

/*
 * The SQL runs on SQLite, PostgreSQL and MySQL. Timestamps are stored in seconds, and drivers differ in
 * whether integers come back as numbers or strings, so every number is converted.
 */

/** Bound parameters per statement stay under D1's limit of 100. */
const BATCH = 90;

const database = (ctx: PluginContext) => ctx.db!;
const seconds = (date: Date) => Math.floor(date.getTime() / 1000);
const iso = (value: unknown) => (value === null || value === undefined ? null : new Date(Number(value) * 1000).toISOString());

/** Returns the message's pixel token, creating it on the first delivery attempt. */
export async function ensureTrackingToken(ctx: PluginContext, messageId: string): Promise<string> {
	const db = database(ctx);
	const columns = "message_tracking (token, message_id, open_count, created_at) VALUES (?, ?, 0, ?)";
	const insert = db.dialect === "mysql" ? `INSERT IGNORE INTO ${columns}` : `INSERT INTO ${columns} ON CONFLICT DO NOTHING`;
	await db.prepare(insert).bind(createTrackingToken(), messageId, seconds(new Date())).run();
	const row = await db.prepare("SELECT token FROM message_tracking WHERE message_id = ?").bind(messageId).first<{ token: string }>();
	if (!row) throw new Error("Could not create the read-receipt token");
	return row.token;
}

/** Records one pixel fetch. Unknown tokens are ignored so the pixel answers the same either way. */
export async function recordOpen(
	ctx: PluginContext,
	token: string,
	request: { userAgent: string | null; asn?: number; country?: string | null; city?: string | null },
	openedAt: Date = new Date(),
): Promise<void> {
	const db = database(ctx);
	const tracking = await db.prepare("SELECT message_id, created_at FROM message_tracking WHERE token = ?").bind(token).first<{ message_id: string; created_at: unknown }>();
	if (!tracking) return;
	if ((await ctx.messages!.get(tracking.message_id))?.direction !== "outbound") return;

	const open = classifyOpen({ ...request, sentAt: new Date(Number(tracking.created_at) * 1000), openedAt });
	const recent = await db
		.prepare(`SELECT opened_at, client, device FROM message_opens WHERE token = ? ORDER BY opened_at DESC LIMIT ${MAX_STORED_OPENS}`)
		.bind(token)
		.all<{ opened_at: unknown; client: string | null; device: string | null }>();
	const latest = recent[0] && { openedAt: new Date(Number(recent[0].opened_at) * 1000), client: recent[0].client, device: recent[0].device };
	if (isDuplicateOpen(latest, { openedAt, client: open.client, device: open.device })) return;

	if (recent.length < MAX_STORED_OPENS) {
		await db
			.prepare("INSERT INTO message_opens (id, token, opened_at, client, device, country, city, automated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
			.bind(`open_${crypto.randomUUID()}`, token, seconds(openedAt), open.client, open.device, open.country, open.city, open.automated)
			.run();
	}
	if (open.automated) return;
	await db
		.prepare("UPDATE message_tracking SET open_count = open_count + 1, first_opened_at = coalesce(first_opened_at, ?), last_opened_at = ? WHERE token = ?")
		.bind(seconds(openedAt), seconds(openedAt), token)
		.run();
}

export async function getMessageTrackingSummary(ctx: PluginContext, messageId: string): Promise<MessageTrackingSummary | null> {
	const db = database(ctx);
	const tracking = await db
		.prepare("SELECT token, open_count, first_opened_at, last_opened_at FROM message_tracking WHERE message_id = ?")
		.bind(messageId)
		.first<{ token: string; open_count: unknown; first_opened_at: unknown; last_opened_at: unknown }>();
	if (!tracking) return null;
	const opens = await db
		.prepare(`SELECT opened_at, client, device, country, city, automated FROM message_opens WHERE token = ? ORDER BY opened_at DESC LIMIT ${MAX_STORED_OPENS}`)
		.bind(tracking.token)
		.all<{ opened_at: unknown; client: string | null; device: string | null; country: string | null; city: string | null; automated: unknown }>();
	const openCount = Number(tracking.open_count);
	return {
		openCount,
		firstOpenedAt: iso(tracking.first_opened_at),
		lastOpenedAt: iso(tracking.last_opened_at),
		onlyAutomated: openCount === 0 && opens.length > 0,
		opens: opens.map((row) => ({
			openedAt: iso(row.opened_at)!,
			client: row.client,
			device: row.device,
			country: row.country,
			city: row.city,
			automated: Boolean(Number(row.automated)),
		})),
	};
}

/** Open counts for the given messages; messages without a pixel are absent from the map. */
export async function getOpenCounts(ctx: PluginContext, messageIds: string[]): Promise<Map<string, number>> {
	const counts = new Map<string, number>();
	try {
		for (let start = 0; start < messageIds.length; start += BATCH) {
			const batch = messageIds.slice(start, start + BATCH);
			const rows = await database(ctx)
				.prepare(`SELECT message_id, open_count FROM message_tracking WHERE message_id IN (${batch.map(() => "?").join(", ")})`)
				.bind(...batch)
				.all<{ message_id: string; open_count: unknown }>();
			for (const row of rows) counts.set(row.message_id, Number(row.open_count));
		}
	} catch (error) {
		// Lists keep working before the read-receipt migration is applied.
		if (!isMissingTableError(error)) throw error;
	}
	return counts;
}

/** The pixel hostname configured for the sender's domain, if any. */
export async function getTrackingHostForSender(ctx: PluginContext, from: string): Promise<string | null> {
	const hostname = /@([^\s<>@]+)>?\s*$/.exec(from)?.[1];
	if (!hostname) return null;
	const domain = await ctx.domains!.getByHostname(hostname);
	if (!domain) return null;
	try {
		return await getDomainTrackingHost(ctx, domain.id);
	} catch (error) {
		if (error instanceof TrackingHostsUnavailableError) return null;
		throw error;
	}
}

/** Null when unset; throws `TrackingHostsUnavailableError` before its migration. */
export async function getDomainTrackingHost(ctx: PluginContext, domainId: string): Promise<string | null> {
	try {
		const row = await database(ctx).prepare("SELECT hostname FROM domain_tracking_hosts WHERE domain_id = ?").bind(domainId).first<{ hostname: string }>();
		return row?.hostname ?? null;
	} catch (error) {
		if (isMissingTableError(error)) throw new TrackingHostsUnavailableError();
		throw error;
	}
}

export async function setDomainTrackingHost(ctx: PluginContext, domainId: string, hostname: string | null): Promise<void> {
	const db = database(ctx);
	if (!hostname) {
		try {
			await db.prepare("DELETE FROM domain_tracking_hosts WHERE domain_id = ?").bind(domainId).run();
		} catch (error) {
			if (isMissingTableError(error)) throw new TrackingHostsUnavailableError();
			throw error;
		}
		return;
	}
	if ((await getDomainTrackingHost(ctx, domainId)) === null) {
		await db.prepare("INSERT INTO domain_tracking_hosts (domain_id, hostname, created_at) VALUES (?, ?, ?)").bind(domainId, hostname, seconds(new Date())).run();
	} else {
		await db.prepare("UPDATE domain_tracking_hosts SET hostname = ? WHERE domain_id = ?").bind(hostname, domainId).run();
	}
}

export class TrackingHostsUnavailableError extends Error {
	constructor() {
		super("Apply pending database migrations to set a read-receipt address");
		this.name = "TrackingHostsUnavailableError";
	}
}
