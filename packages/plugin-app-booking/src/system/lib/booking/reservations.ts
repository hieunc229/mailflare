import { and, desc, eq, gt, inArray, lt } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { bookings } from "@mailflare/plugin-sdk/host/db/schema";
import { isMissingTableError } from "@mailflare/plugin-sdk/host/lib/database-errors";
import { newId } from "@mailflare/plugin-sdk/host/lib/ids";

/*
 * Booking's own list of bookings (`bookings`), so a host can share a page and see who booked without Calendar.
 * One row per host; `group_id` ties the rows of one booking together.
 */

export type ReservationEvent = { id: string; name: string; hostIds: string[] };
export type ReservationGuest = { name: string; email: string; otherEmails?: string[]; notes?: string };

/** Whether the `bookings` table exists yet (it arrives with Booking's migration, which can run after the deploy). */
export async function reservationsAvailable(env: CloudflareEnv): Promise<boolean> {
	try {
		await getDb(env).select({ id: bookings.id }).from(bookings).limit(1);
		return true;
	} catch (error) {
		if (isMissingTableError(error)) return false;
		throw error;
	}
}

/** `(start, end) => busy` from confirmed bookings of these hosts over [from, to). Empty when the table is not there yet. */
export async function reservationBusyChecker(env: CloudflareEnv, hostIds: string[], from: Date, to: Date): Promise<(start: Date, end: Date) => boolean> {
	let rows: { startsAt: Date; endsAt: Date }[];
	try {
		rows = await getDb(env).select({ startsAt: bookings.startsAt, endsAt: bookings.endsAt }).from(bookings).where(and(inArray(bookings.hostId, hostIds), eq(bookings.status, "confirmed"), lt(bookings.startsAt, to), gt(bookings.endsAt, from)));
	} catch (error) {
		if (isMissingTableError(error)) return () => false;
		throw error;
	}
	return (start, end) => rows.some((row) => row.startsAt < end && row.endsAt > start);
}

/**
 * Takes a time for every host of the event in one conditional insert: the rows go in only when no host has a
 * confirmed booking that overlaps, so two guests racing for the same time cannot both win. Returns the group id, or
 * null when the time was taken. (MySQL has no partial unique index, so the rule is in the statement itself.)
 */
export async function claimReservation(env: CloudflareEnv, event: ReservationEvent, guest: ReservationGuest, startsAt: string, endsAt: string): Promise<string | null> {
	const hostIds = event.hostIds;
	const start = Math.floor(new Date(startsAt).getTime() / 1000);
	const end = Math.floor(new Date(endsAt).getTime() / 1000);
	const now = Math.floor(Date.now() / 1000);
	const groupId = newId("bkg");
	const requested = sql.join(hostIds.map((id) => sql`select ${newId("bkr")} as row_id, ${id} as host_id`), sql` union all `);
	const hostList = sql.join(hostIds.map((id) => sql`${id}`), sql`, `);
	const column = (name: string) => sql.identifier(name);
	const columns = sql.join(["id", "group_id", "event_id", "event_name", "host_id", "starts_at", "ends_at", "guest_name", "guest_email", "other_guests", "notes", "status", "created_at"].map(column), sql`, `);
	const result = await getDb(env).run(sql`insert into ${bookings} (${columns})
		select requested.row_id, ${groupId}, ${event.id}, ${event.name}, requested.host_id, ${start}, ${end}, ${guest.name}, ${guest.email},
			${JSON.stringify(guest.otherEmails ?? [])}, ${guest.notes ?? ""}, 'confirmed', ${now}
		from (${requested}) requested
		where (select count(*) from ${bookings} taken where taken.${column("host_id")} in (${hostList}) and taken.${column("status")} = 'confirmed'
			and taken.${column("starts_at")} < ${end} and taken.${column("ends_at")} > ${start}) = 0`);
	const changes = (result as unknown as { meta: { changes: number } }).meta.changes;
	return changes === hostIds.length ? groupId : null;
}

/** Gives a claimed time back (Calendar refused it after the row was taken). */
export async function releaseReservation(env: CloudflareEnv, groupId: string): Promise<void> {
	await getDb(env).delete(bookings).where(eq(bookings.groupId, groupId));
}

export type ReservationRow = typeof bookings.$inferSelect;

/** A host's bookings, newest start first. */
export async function listReservations(env: CloudflareEnv, hostId: string, limit = 200): Promise<ReservationRow[]> {
	try {
		return await getDb(env).select().from(bookings).where(eq(bookings.hostId, hostId)).orderBy(desc(bookings.startsAt)).limit(limit);
	} catch (error) {
		if (isMissingTableError(error)) return [];
		throw error;
	}
}

/** Cancels one booking of this host (all hosts' rows of the same booking go with it). Returns the cancelled row, or null if it was not theirs or already cancelled. */
export async function cancelReservation(env: CloudflareEnv, hostId: string, id: string): Promise<ReservationRow | null> {
	const db = getDb(env);
	const [row] = await db.select().from(bookings).where(and(eq(bookings.id, id), eq(bookings.hostId, hostId), eq(bookings.status, "confirmed"))).limit(1);
	if (!row) return null;
	await db.update(bookings).set({ status: "cancelled" }).where(and(eq(bookings.groupId, row.groupId), eq(bookings.status, "confirmed")));
	return row;
}
