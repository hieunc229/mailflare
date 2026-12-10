import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { calendarEvents } from "@mailflare/plugin-sdk/host/db/schema";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { getCurrentUser } from "@mailflare/plugin-sdk/host/lib/auth/cookies";
import { hasValidSessionMutationOrigin } from "@mailflare/plugin-sdk/host/lib/auth/origin";
import { calendarAccessError } from "@mailflare/plugin-sdk/host/lib/calendar/api-auth";
import { readCalendarConfirmation } from "@mailflare/plugin-sdk/host/lib/calendar/confirmation";
import { runCalendarTool } from "../../../tools/calendar-tools";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

async function describe(env: CloudflareEnv, userId: string, name: string, input: unknown) {
	if (name === "create_event") {
		// Shown in full: attendees, repeat and text all come from the assistant.
		const event = input as { title: string; startsAt: string; repeat?: string };
		return { action: "create", events: [{ id: "new", title: event.title, repeats: !!event.repeat && event.repeat !== "none", startsAt: event.startsAt }], changes: [input] };
	}
	const body = input as { updates?: { eventId: string }[]; eventIds?: string[] };
	const ids = body.updates?.map((item) => item.eventId) ?? body.eventIds ?? [];
	const rows = ids.length ? await getDb(env).select({ id: calendarEvents.id, title: calendarEvents.title, repeat: calendarEvents.repeat, startsAt: calendarEvents.startsAt }).from(calendarEvents).where(and(eq(calendarEvents.userId, userId), inArray(calendarEvents.id, ids))) : [];
	return { action: name === "delete_events" ? "delete" : "update", events: rows.map((row) => ({ id: row.id, title: row.title, repeats: row.repeat !== "none", startsAt: row.startsAt.toISOString() })), changes: body.updates ?? null };
}

/** Preview what an assistant asked to do to the calendar. */
async function getHandler(request: Request) {
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
	const denied = calendarAccessError(user);
	if (denied) return denied;
	const confirmation = await readCalendarConfirmation(env, new URL(request.url).searchParams.get("token") ?? "", user.id);
	if (!confirmation) return Response.json({ error: "This request has expired or is not valid" }, { status: 404 });
	return Response.json(await describe(env, user.id, confirmation.name, confirmation.input));
}

/** The signed-in user approves it; only now does the change run. */
async function postHandler(request: Request) {
	const env = getEnv();
	const user = await getCurrentUser(env, request);
	if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
	const denied = calendarAccessError(user);
	if (denied) return denied;
	if (!hasValidSessionMutationOrigin(request)) return Response.json({ error: "Invalid origin" }, { status: 403 });
	const { token } = (await request.json().catch(() => ({}))) as { token?: string };
	const confirmation = await readCalendarConfirmation(env, token ?? "", user.id);
	if (!confirmation) return Response.json({ error: "This request has expired or is not valid" }, { status: 404 });
	try {
		return Response.json(await runCalendarTool({ env, user, confirmed: true }, confirmation.name, confirmation.input));
	} catch (error) {
		return Response.json({ error: error instanceof Error ? error.message : "The change could not be applied" }, { status: 409 });
	}
}

export const GET = appGate("app-calendar", getHandler);
export const POST = appGate("app-calendar", postHandler);
