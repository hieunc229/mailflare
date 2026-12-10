import { and, eq } from "drizzle-orm";
import { isUniqueConstraintError } from "@mailflare/plugin-sdk/host/lib/database-errors";
import { NextResponse } from "next/server";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { bookingEvents } from "@mailflare/plugin-sdk/host/db/schema";
import { getCurrentUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { hasValidSessionMutationOrigin } from "@mailflare/plugin-sdk/host/lib/auth/origin";
import { parseBookingEventInput } from "@mailflare/plugin-sdk/host/lib/booking/utils";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { calendarAccessError } from "@mailflare/plugin-sdk/host/lib/calendar/api-auth";
import type { BookingEventRouteContext } from "./types";
import { validBookingHostIds } from "@mailflare/plugin-sdk/host/lib/booking/hosts";
import { getLicenseEntitlements } from "@mailflare/plugin-sdk/host/lib/licenses/service";
import { ConfirmationTemplatesUnavailableError, saveConfirmationTemplate, withConfirmationTemplates } from "@mailflare/plugin-sdk/host/lib/booking/confirmation-templates";
import { parseConfirmationTemplateInput } from "@mailflare/plugin-sdk/host/lib/booking/confirmation-utils";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

async function patchHandler(request: Request, { params }: BookingEventRouteContext) {
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
	const denied = calendarAccessError(user);
	if (denied) return denied;
	if (!hasValidSessionMutationOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
	const body = await request.json().catch(() => null);
	const input = parseBookingEventInput(body);
	if (!input) return NextResponse.json({ error: "Enter valid booking details and availability." }, { status: 400 });
	const confirmation = parseConfirmationTemplateInput(body);
	if (confirmation === null) return NextResponse.json({ error: "Check the confirmation email's subject and message." }, { status: 400 });
	const { eventId } = await params;
	const db = getDb(env);
	const canManageHosts = user.role === "admin" && (await getLicenseEntitlements(env)).canShareMailboxes;
	const hostIds = await validBookingHostIds(db, user.id, input.hostIds, canManageHosts);
	if (!hostIds) return NextResponse.json({ error: "Choose users from the host list." }, { status: 400 });
	const [taken] = await db.select({ id: bookingEvents.id }).from(bookingEvents).where(and(eq(bookingEvents.userId, user.id), eq(bookingEvents.slug, input.slug))).limit(1);
	if (taken && taken.id !== eventId) return NextResponse.json({ error: "This event link is already in use." }, { status: 409 });
	try {
		const [event] = await db.update(bookingEvents).set({ ...input, hostIds: JSON.stringify(hostIds), weekdays: JSON.stringify(input.weekdays), timeRanges: JSON.stringify(input.timeRanges), updatedAt: new Date() }).where(and(eq(bookingEvents.id, eventId), eq(bookingEvents.userId, user.id))).returning();
		if (!event) return NextResponse.json({ error: "Booking event not found" }, { status: 404 });
		if (confirmation) await saveConfirmationTemplate(db, event.id, confirmation);
		const [saved] = await withConfirmationTemplates(db, [event]);
		return NextResponse.json({ event: saved });
	} catch (error) {
		if (isUniqueConstraintError(error)) return NextResponse.json({ error: "This event link is already in use." }, { status: 409 });
		if (error instanceof ConfirmationTemplatesUnavailableError) return NextResponse.json({ error: error.message }, { status: 409 });
		throw error;
	}
}

async function deleteHandler(request: Request, { params }: BookingEventRouteContext) {
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
	const denied = calendarAccessError(user);
	if (denied) return denied;
	if (!hasValidSessionMutationOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
	const { eventId } = await params;
	const [event] = await getDb(env).delete(bookingEvents).where(and(eq(bookingEvents.id, eventId), eq(bookingEvents.userId, user.id))).returning();
	return event ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Booking event not found" }, { status: 404 });
}

export const PATCH = appGate("app-booking", patchHandler);
export const DELETE = appGate("app-booking", deleteHandler);
