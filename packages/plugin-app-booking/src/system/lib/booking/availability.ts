import { zonedDateFields } from "@mailflare/plugin-sdk/host/lib/time/utils";
import { calendarService } from "./calendar-service";
import { reservationBusyChecker, reservationsAvailable } from "./reservations";
import { slotFromLocalDate, timeToMinutes } from "@mailflare/plugin-sdk/host/lib/booking/utils";
import type { BookingEventRecord } from "@mailflare/plugin-sdk/host/lib/booking/types";

export async function availableBookingSlots(env: CloudflareEnv, event: BookingEventRecord, days = 14) {
	const now = new Date();
	const today = zonedDateFields(now, event.timeZone);
	today.setUTCHours(0, 0, 0, 0);
	const end = new Date(now.getTime() + (days + 2) * 86_400_000);
	// Busy times are Booking's own bookings, plus the hosts' calendars when Calendar is on. With neither Calendar nor
	// the `bookings` table (its migration has not run yet) nothing can promise a slot is free, so none is offered.
	const calendar = await calendarService(env);
	if (!calendar && !(await reservationsAvailable(env))) return [];
	const calendarBusy = calendar ? await calendar.busyChecker(env, event.hostIds, now, end) : () => false;
	const reservedBusy = await reservationBusyChecker(env, event.hostIds, now, end);
	const busy = (start: Date, finish: Date) => calendarBusy(start, finish) || reservedBusy(start, finish);
	const slots: { startsAt: string; endsAt: string; localDate: string; time: string }[] = [];
	for (let offset = 0; offset < days; offset++) {
		const day = new Date(today);
		day.setUTCDate(day.getUTCDate() + offset);
		if (!event.weekdays.includes(day.getUTCDay())) continue;
		const localDate = day.toISOString().slice(0, 10);
		for (const range of event.timeRanges) for (let minute = timeToMinutes(range.startTime); minute + event.durationMinutes <= timeToMinutes(range.endTime); minute += 15) {
			const time = `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
			const slot = slotFromLocalDate(event, localDate, time);
			if (!slot || slot.startsAt.getTime() < now.getTime() + 60 * 60_000) continue;
			if (busy(slot.startsAt, slot.endsAt)) continue;
			slots.push({ startsAt: slot.startsAt.toISOString(), endsAt: slot.endsAt.toISOString(), localDate, time });
		}
	}
	return slots;
}
