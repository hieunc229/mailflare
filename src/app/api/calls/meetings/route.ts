import { and, desc, eq, ne } from "drizzle-orm";
import { getDb } from "@/db";
import { meetingLinks } from "@/db/schema";
import { requireSessionUser } from "@/lib/api/auth";
import { appGate } from "@/lib/apps/gate";
import { hasValidSessionMutationOrigin } from "@/lib/auth/origin";
import { getEnv } from "@/lib/cloudflare";
import { newId } from "@/lib/ids";
import { deleteMeeting, ensureMeetingLink, expireInstantRooms } from "@/lib/meetings/service";
import { MeetingError } from "@/lib/meetings/utils";

/** The calls of the signed-in account: the rooms of its events and the calls it started, newest first. */
async function getHandler(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	// Old rooms of calls started "now" are closed here, when their owner looks at the list.
	await expireInstantRooms(env, auth.user.id).catch((error) => console.error("Expiring old call rooms failed", error));
	const rows = await getDb(env)
		.select({ id: meetingLinks.id, eventId: meetingLinks.eventId, joinUrl: meetingLinks.joinUrl, startsAt: meetingLinks.startsAt, endsAt: meetingLinks.endsAt })
		.from(meetingLinks)
		.where(and(eq(meetingLinks.userId, auth.user.id), eq(meetingLinks.status, "ready"), ne(meetingLinks.joinUrl, "")))
		.orderBy(desc(meetingLinks.startsAt))
		.limit(50);
	// Whether a room has video is part of its address (`m=v`), which the provider signed when the room was made.
	const meetings = rows.map((row) => ({ id: row.id, joinUrl: row.joinUrl as string, startsAt: row.startsAt.getTime(), endsAt: row.endsAt.getTime(), instant: row.eventId.startsWith("instant:"), video: !row.joinUrl?.includes("m=a") }));
	return Response.json({ meetings }, { headers: { "Cache-Control": "no-store" } });
}

/** Starts a call now, without a calendar event: `{ video: true }` for a video call, `{ video: false }` for voice only. The address comes back. */
async function postHandler(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	if (!hasValidSessionMutationOrigin(request)) return Response.json({ error: "Invalid origin" }, { status: 403 });
	const body = (await request.json().catch(() => null)) as { video?: unknown } | null;
	const requestId = newId("instant");
	const now = new Date();
	try {
		const link = await ensureMeetingLink(env, { userId: auth.user.id, eventRef: `instant:${requestId}`, requestId, title: body?.video === false ? "Call" : "Video call", startsAt: now, endsAt: new Date(now.getTime() + 60 * 60 * 1000), video: body?.video !== false });
		return Response.json({ meetingId: link.meetingId, joinUrl: link.joinUrl }, { status: 201 });
	} catch (error) {
		if (error instanceof MeetingError) return Response.json({ error: error.message, code: error.code }, { status: error.code === "provider_failed" ? 502 : error.code === "bad_request" ? 400 : 409 });
		throw error;
	}
}

/** Deletes one of the account's rooms: `DELETE ?id=<meeting id>`. Everyone inside leaves and the link stops working. */
async function deleteHandler(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	if (!hasValidSessionMutationOrigin(request)) return Response.json({ error: "Invalid origin" }, { status: 403 });
	const id = new URL(request.url).searchParams.get("id");
	if (!id) return Response.json({ error: "id is required" }, { status: 400 });
	if (!(await deleteMeeting(env, auth.user.id, id))) return Response.json({ error: "Call not found" }, { status: 404 });
	return new Response(null, { status: 204 });
}

export const GET = appGate("app-calls", getHandler);
export const POST = appGate("app-calls", postHandler);
export const DELETE = appGate("app-calls", deleteHandler);
