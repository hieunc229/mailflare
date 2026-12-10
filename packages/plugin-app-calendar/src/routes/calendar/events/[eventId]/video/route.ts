import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { calendarEvents, meetingLinks } from "@mailflare/plugin-sdk/host/db/schema";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";
import { authorizeCalendarRequest, calendarKeyCanSendInvitations } from "@mailflare/plugin-sdk/host/lib/calendar/api-auth";
import { sendToAttendees } from "@mailflare/plugin-sdk/host/lib/calendar/invite-delivery";
import { createCalendarInvitation } from "@mailflare/plugin-sdk/host/lib/calendar/utils";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { sendEmail } from "@mailflare/plugin-sdk/host/lib/email/send";
import { ensureMeetingLink, holdMeetingInvites } from "@mailflare/plugin-sdk/host/lib/meetings/service";
import { MeetingError, withJoinLine } from "@mailflare/plugin-sdk/host/lib/meetings/utils";
import { readJsonObject } from "@mailflare/plugin-sdk/host/lib/http/request";
import type { CalendarEventRouteParams } from "../types";

/**
 * Retries the room of an event whose first attempt failed, then sends the invitations that were held back. The same
 * request id is reused, so a room that the provider already made after a time-out is the one returned.
 */
async function postHandler(request: Request, { params }: CalendarEventRouteParams) {
	const env = getEnv();
	const { user, key, error } = await authorizeCalendarRequest(env, request, "calendar:write");
	if (error) return error;
	const { eventId } = await params;
	const input = (await readJsonObject<{ from?: string; mailboxId?: string | null }>(request)) ?? {};
	const db = getDb(env);
	const [event] = await db.select().from(calendarEvents).where(and(eq(calendarEvents.id, eventId), eq(calendarEvents.userId, user.id))).limit(1);
	if (!event) return NextResponse.json({ error: "Event not found" }, { status: 404 });
	const [meeting] = await db.select().from(meetingLinks).where(and(eq(meetingLinks.userId, user.id), eq(meetingLinks.eventId, event.id))).limit(1);
	if (!meeting) return NextResponse.json({ error: "This event did not ask for a video call" }, { status: 409 });
	if (meeting.status === "ready" || meeting.status === "cancelled") return NextResponse.json({ error: "This event already has its video call" }, { status: 409 });
	let link;
	try {
		link = await ensureMeetingLink(env, { userId: user.id, eventRef: event.id, requestId: meeting.requestId, title: event.title, startsAt: event.startsAt, endsAt: event.endsAt });
	} catch (cause) {
		if (!(cause instanceof MeetingError)) throw cause;
		return NextResponse.json({ error: cause.message, code: cause.code }, { status: cause.code === "provider_failed" ? 502 : 409 });
	}
	const description = withJoinLine(event.description, link.joinUrl);
	await db.update(calendarEvents).set({ description, updatedAt: new Date() }).where(eq(calendarEvents.id, event.id));
	let attendees: string[] = [];
	try { attendees = (JSON.parse(event.attendees || "[]") as string[]).filter((address) => /^\S+@\S+\.\S+$/.test(address)); } catch { attendees = []; }
	const mailboxId = input.mailboxId ?? event.mailboxId;
	let inviteErrors: string[] = [];
	// Only invitations that were held back are sent here; ones already out are never sent twice.
	if (meeting.invitesHeld && attendees.length && mailboxId && input.from) {
		if (!calendarKeyCanSendInvitations(key, mailboxId)) return NextResponse.json({ error: "Sending invitations requires mail send permission for this mailbox" }, { status: 403 });
		const file = createCalendarInvitation({ title: event.title, description, location: event.location, startsAt: event.startsAt, endsAt: event.endsAt, uid: event.id, allDay: event.allDay, timeZone: event.timeZone, organizer: input.from, attendees, sequence: 0, reminderMinutes: event.reminderMinutes, repeat: "none", repeatDays: [], repeatAnchorDay: null, repeatUntil: null, repeatInterval: 1, repeatWeekday: null, repeatWeek: null, excludedOccurrences: [], overrides: [] });
		inviteErrors = await sendToAttendees(env, attendees, (to) => sendEmail(env, { userId: user.id, mailboxId, from: input.from!, to, subject: `Invitation: ${event.title}`, text: description || `You are invited to ${event.title}.`, attachments: [{ filename: "invite.ics", type: "text/calendar; charset=utf-8", content: file }] }));
	}
	if (meeting.invitesHeld && !inviteErrors.length) await holdMeetingInvites(env, user.id, meeting.requestId, false);
	return NextResponse.json({ meeting: { status: "ready", joinUrl: link.joinUrl }, ...(inviteErrors.length ? { inviteErrors } : {}) });
}

export const POST = appGate("app-calendar", postHandler);
