import { eq, inArray } from "drizzle-orm";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { calendarEventOverrides, calendarEvents } from "@mailflare/plugin-sdk/host/db/schema";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { authenticateApiKeyValue } from "@mailflare/plugin-sdk/host/lib/api/key-auth";
import { calendarAccessError } from "@mailflare/plugin-sdk/host/lib/calendar/api-auth";
import { buildCalendarFeed, type FeedOccurrenceOverride } from "@mailflare/plugin-sdk/host/lib/calendar/feed";
import { chunkIds } from "@mailflare/plugin-sdk/host/lib/calendar/chunks";
import { isOffCalendarResponse } from "@mailflare/plugin-sdk/host/lib/calendar/response-status";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";

/**
 * Read-only iCalendar subscription. Google Calendar, Outlook and Apple Calendar fetch a URL without
 * custom headers, so the API key (scope calendar:read) travels in the query string. Create a key that
 * has only that scope and revoke it from Settings to cut off the subscription.
 */
async function getHandler(request: Request) {
	const env = getEnv();
	const url = new URL(request.url);
	const key = await authenticateApiKeyValue(env, url.searchParams.get("key") ?? "");
	// A URL ends up in browser history, proxy logs and the subscribing service, so only a key that can do
	// nothing but read the calendar is accepted here (exact match: hasScope would also let a "*" key through). A mail, JMAP or write key in this position is refused.
	if (!key || key.scopes.length !== 1 || key.scopes[0] !== "calendar:read") return new Response("Unauthorized", { status: 401, headers: { "Cache-Control": "no-store" } });
	const denied = calendarAccessError(key.user);
	if (denied) return denied;
	const events = await getDb(env).select().from(calendarEvents).where(eq(calendarEvents.userId, key.user.id)).orderBy(calendarEvents.startsAt);
	// Invitations still waiting for an answer, and declined or cancelled events, are not on the calendar, so other apps do not see them.
	const visible = events.filter((event) => !isOffCalendarResponse(event.responseStatus)).map((event) => ({ ...event, repeat: event.repeat }));
	const overrides = new Map<string, FeedOccurrenceOverride[]>();
	if (visible.length) {
		for (const chunk of chunkIds(visible.map((event) => event.id))) {
			const rows = await getDb(env).select().from(calendarEventOverrides).where(inArray(calendarEventOverrides.eventId, chunk));
			for (const row of rows) {
				const list = overrides.get(row.eventId) ?? [];
				list.push({ occurrenceMs: row.occurrenceMs, startsAt: row.startsAt, endsAt: row.endsAt });
				overrides.set(row.eventId, list);
			}
		}
	}
	const body = buildCalendarFeed(visible, { name: "Mailflare" }, overrides);
	return new Response(body, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="mailflare.ics"', "Cache-Control": "private, max-age=300", "X-Robots-Tag": "noindex" } });
}

export const GET = appGate("app-calendar", getHandler);
