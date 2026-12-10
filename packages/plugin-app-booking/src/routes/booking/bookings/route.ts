import { NextResponse } from "next/server";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";
import { getCurrentUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { hasValidSessionMutationOrigin } from "@mailflare/plugin-sdk/host/lib/auth/origin";
import { calendarService } from "@mailflare/plugin-sdk/host/lib/booking/calendar-service";
import { cancelReservation, listReservations } from "@mailflare/plugin-sdk/host/lib/booking/reservations";
import { calendarAccessError } from "@mailflare/plugin-sdk/host/lib/calendar/api-auth";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";

/** The host's own bookings: who booked, when, and the status. */
async function getHandler(request: Request) {
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
	const denied = calendarAccessError(user);
	if (denied) return denied;
	const rows = await listReservations(env, user.id);
	return NextResponse.json({
		bookings: rows.map((row) => ({
			id: row.id,
			eventName: row.eventName,
			startsAt: row.startsAt.toISOString(),
			endsAt: row.endsAt.toISOString(),
			guestName: row.guestName,
			guestEmail: row.guestEmail,
			otherGuests: parseList(row.otherGuests),
			notes: row.notes,
			status: row.status,
		})),
	});
}

/** Cancels one booking (`?id=`), which frees the time again, and removes the events Calendar made for it. */
async function deleteHandler(request: Request) {
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
	const denied = calendarAccessError(user);
	if (denied) return denied;
	if (!hasValidSessionMutationOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
	const id = new URL(request.url).searchParams.get("id");
	if (!id) return NextResponse.json({ error: "Missing booking id" }, { status: 400 });
	const row = await cancelReservation(env, user.id, id);
	if (!row) return NextResponse.json({ error: "Booking not found" }, { status: 404 });
	const calendar = await calendarService(env);
	if (calendar?.cancelBookedEvents) {
		const hostRows = await listReservations(env, user.id, 1000);
		const hostIds = [...new Set([row.hostId, ...hostRows.filter((item) => item.groupId === row.groupId).map((item) => item.hostId)])];
		await calendar.cancelBookedEvents(env, { hostIds, name: row.eventName }, { name: row.guestName }, row.startsAt.toISOString(), row.endsAt.toISOString()).catch((error: unknown) => console.warn("Removing the calendar events of a cancelled booking failed", error));
	}
	return NextResponse.json({ cancelled: true });
}

function parseList(value: string): string[] {
	try {
		const parsed: unknown = JSON.parse(value);
		return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
	} catch {
		return [];
	}
}

export const GET = appGate("app-booking", getHandler);
export const DELETE = appGate("app-booking", deleteHandler);
