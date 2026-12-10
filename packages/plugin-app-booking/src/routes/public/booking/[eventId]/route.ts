import { NextResponse } from "next/server";
import { availableBookingSlots } from "@mailflare/plugin-sdk/host/lib/booking/availability";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { calendarService } from "@mailflare/plugin-sdk/host/lib/booking/calendar-service";
import { sendBookingConfirmation, sendBookingHostNotices } from "@mailflare/plugin-sdk/host/lib/booking/confirmation";
import { claimReservation, releaseReservation, reservationsAvailable } from "@mailflare/plugin-sdk/host/lib/booking/reservations";
import { allowBookingAttempt } from "@mailflare/plugin-sdk/host/lib/auth/rate-limit";
import { pickGuestLocale } from "@mailflare/plugin-sdk/host/lib/booking/confirmation-utils";
import type { PublicBookingRouteContext, PublicBookingSubmission } from "./types";
import { loadPublicBookingEvent, parseBookingGuestEmails } from "./utils";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

async function getHandler(request: Request, { params }: PublicBookingRouteContext) {
	const { eventId } = await params;
	const found = await loadPublicBookingEvent(eventId, new URL(request.url).searchParams.get("username"));
	if (!found) return NextResponse.json({ error: "Booking event not found" }, { status: 404 });
	const slots = await availableBookingSlots(getEnv(), found.event, 60);
	return NextResponse.json({ event: found.event, hostName: found.hostName, slots });
}

async function postHandler(request: Request, { params }: PublicBookingRouteContext) {
	if (!(await allowBookingAttempt(getEnv(), request))) return NextResponse.json({ error: "Too many booking attempts. Try again in a minute." }, { status: 429 });
	const { eventId } = await params;
	const found = await loadPublicBookingEvent(eventId, new URL(request.url).searchParams.get("username"));
	if (!found) return NextResponse.json({ error: "Booking event not found" }, { status: 404 });
	const body = await request.json().catch(() => null) as PublicBookingSubmission | null;
	const name = typeof body?.name === "string" ? body.name.trim() : "";
	const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
	if (!name || name.length > 120 || !/^\S+@\S+\.\S+$/.test(email) || email.length > 254 || typeof body?.startsAt !== "string") return NextResponse.json({ error: "Enter your name, email, and a time." }, { status: 400 });
	const guestEmails = parseBookingGuestEmails(body?.guestEmails, email);
	const notes = typeof body?.notes === "string" ? body.notes.trim() : "";
	if (!guestEmails || notes.length > 2000 || (body?.notes !== undefined && typeof body.notes !== "string")) return NextResponse.json({ error: "Check the guest emails and meeting notes." }, { status: 400 });
	const slots = await availableBookingSlots(getEnv(), found.event, 60);
	const slot = slots.find((item) => item.startsAt === body.startsAt);
	if (!slot) return NextResponse.json({ error: "That time is no longer available." }, { status: 409 });
	const env = getEnv();
	// Booking keeps its own `bookings` row, so it works without Calendar. With Calendar on the hosts also get calendar events.
	const calendar = await calendarService(env);
	const ownList = await reservationsAvailable(env);
	if (!calendar && !ownList) return NextResponse.json({ error: "Booking is not available right now." }, { status: 503 });
	let groupId: string | null = null;
	if (ownList) {
		// The claim is one conditional write: when it fails, someone else took the time.
		groupId = await claimReservation(env, { id: found.event.id, name: found.event.name, hostIds: found.event.hostIds }, { name, email, otherEmails: guestEmails, notes }, slot.startsAt, slot.endsAt);
		if (!groupId) return NextResponse.json({ error: "That time is no longer available." }, { status: 409 });
	}
	if (calendar) {
		let added = false;
		try {
			added = await calendar.bookEvents(env, found.event, { name, email, otherEmails: guestEmails, notes }, slot.startsAt, slot.endsAt);
		} catch (error) {
			if (groupId) await releaseReservation(env, groupId).catch(() => undefined);
			throw error;
		}
		// Calendar refused (a host is busy there): give the time back.
		if (!added) {
			if (groupId) await releaseReservation(env, groupId);
			return NextResponse.json({ error: "That time is no longer available." }, { status: 409 });
		}
	}
	const locale = pickGuestLocale(/(?:^|;\s*)mailflare-locale=([^;]+)/.exec(request.headers.get("cookie") ?? "")?.[1], request.headers.get("accept-language"));
	await sendBookingHostNotices(env, { event: found.event, hostIds: found.event.hostIds, guestName: name, guestEmail: email, otherGuests: guestEmails, notes, startsAt: slot.startsAt, endsAt: slot.endsAt, publicOrigin: new URL(request.url).origin });
	await sendBookingConfirmation(getEnv(), { event: found.event, hostName: found.hostName, guestName: name, guestEmail: email, notes, startsAt: slot.startsAt, endsAt: slot.endsAt, locale, publicOrigin: new URL(request.url).origin });
	return NextResponse.json({ booked: true, startsAt: slot.startsAt, endsAt: slot.endsAt });
}

export const GET = appGate("app-booking", getHandler);
export const POST = appGate("app-booking", postHandler);
