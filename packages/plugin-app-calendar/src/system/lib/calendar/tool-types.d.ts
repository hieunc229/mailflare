import type { SessionUser } from "@mailflare/plugin-sdk/host/lib/auth/types";

export type CalendarToolContext = {
	env: CloudflareEnv;
	user: SessionUser;
	timeZone?: string;
	/** Where an assistant call came from; in chat, creating an event is only proposed. */
	origin?: "chat" | "auto" | "mcp";
	/** Set only by the in-app confirmation endpoint after the signed-in user approved this exact change. */
	confirmed?: boolean;
};
export type CalendarToolName = "get_schedule" | "search_events" | "get_event" | "create_event" | "update_events" | "delete_events" | "find_free_time" | "get_calendars";
