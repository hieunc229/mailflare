import type { CalendarRepeat } from "@mailflare/plugin-sdk/host/lib/calendar/types";

export type CalendarEventInput = {
	title: string;
	description?: string;
	location?: string;
	attendees?: string[];
	color?: string;
	repeat?: CalendarRepeat;
	repeatDays?: number[];
	repeatAnchorDay?: number;
	/** Step between recurrences: every N days/weeks/months/years (1..999). */
	repeatInterval?: number;
	/** Weekday (0-6) and week (1-5, -1 = last) of an nth-weekday monthly repeat; both set or both absent. */
	repeatWeekday?: number | null;
	repeatWeek?: number | null;
	/** When the repeat stops (exclusive): the first start that is no longer part of it. Null clears it; absent keeps it. */
	repeatUntil?: string | null;
	/** A whole-day event: startsAt is midnight of the first day, endsAt midnight after the last (exclusive). Absent keeps the current value. */
	allDay?: boolean;
	reminderMinutes?: number | null;
	timeZone?: string;
	effectiveFrom?: string;
	moveOccurrenceToPast?: boolean;
	startsAt: string;
	endsAt: string;
	mailboxId?: string | null;
	from?: string;
	/** Ask Video Calls for a room. Needs `requestId`. */
	videoCall?: boolean;
	/** Chosen by the client and kept across retries, so a repeated request gives one event and one room. */
	requestId?: string;
	/** After a failed room: send the invitations anyway, without a link. */
	sendWithoutVideo?: boolean;
};
