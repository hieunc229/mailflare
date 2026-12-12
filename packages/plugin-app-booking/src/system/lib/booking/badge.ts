import { and, count, eq, gt } from "drizzle-orm";
import type { AppBadge } from "@mailflare/plugin-sdk";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { bookings } from "@mailflare/plugin-sdk/host/db/schema";

/** Confirmed bookings of this host that have not started. */
export async function upcomingBookingCount(ctx: Parameters<AppBadge>[0]): Promise<number> {
	const [row] = await getDb(ctx.env as CloudflareEnv).select({ total: count() }).from(bookings).where(and(
		eq(bookings.hostId, ctx.user.id),
		eq(bookings.status, "confirmed"),
		gt(bookings.startsAt, new Date()),
	));
	return Number(row?.total) || 0;
}
