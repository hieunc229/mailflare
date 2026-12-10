"use client";

import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { Badge, Button, confirmDestructive, EmptyState, List, ListRow, SectionHeading, Skeleton } from "@mailflare/plugin-sdk/host/design-system";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import { authFetch } from "@mailflare/plugin-sdk/host/lib/auth/client";
import { getUserTimeZone } from "@mailflare/plugin-sdk/host/lib/time/utils";

type Booking = {
	id: string;
	eventName: string;
	startsAt: string;
	endsAt: string;
	guestName: string;
	guestEmail: string;
	otherGuests: string[];
	notes: string;
	status: "confirmed" | "cancelled";
};

/** Who booked and when, for the signed-in host. Works with or without Calendar. */
export function BookingsList() {
	const { t } = useLanguage();
	const [bookings, setBookings] = useState<Booking[] | null>(null);
	const [busyId, setBusyId] = useState<string | null>(null);

	const load = useCallback(() => authFetch("/api/booking/bookings")
		.then(async (response) => {
			if (!response.ok) throw new Error();
			return ((await response.json()) as { bookings: Booking[] }).bookings;
		})
		.then(setBookings)
		.catch(() => {
			toast.error(t("booking.bookingsLoadFailed"));
			setBookings([]);
		}), [t]);

	useEffect(() => {
		// The first read happens after the render, so nothing is set while the effect runs.
		void load();
	}, [load]);

	async function cancel(booking: Booking) {
		if (!await confirmDestructive(t("booking.cancelBookingConfirm", { name: booking.guestName }))) return;
		setBusyId(booking.id);
		try {
			const response = await authFetch(`/api/booking/bookings?id=${encodeURIComponent(booking.id)}`, { method: "DELETE" });
			if (!response.ok) throw new Error();
			await load();
		} catch {
			toast.error(t("booking.cancelBookingFailed"));
		} finally {
			setBusyId(null);
		}
	}

	const zone = getUserTimeZone();
	const format = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: zone });

	return (
		<section aria-label={t("booking.bookings")} className="space-y-3 pb-24 pt-8">
			<SectionHeading title={t("booking.bookings")} description={t("booking.bookingsHint")} />
			{bookings === null ? (
				<Skeleton className="h-16 w-full" />
			) : bookings.length === 0 ? (
				<EmptyState>{t("booking.bookingsNone")}</EmptyState>
			) : (
				<List>
					{bookings.map((booking) => (
						<ListRow key={booking.id} className="flex-wrap items-center gap-3">
							<div className="min-w-0 flex-1">
								<p className="truncate text-sm font-semibold text-fg">{booking.guestName} <span className="font-normal text-fg-muted">({booking.guestEmail})</span></p>
								<p className="text-sm text-fg-muted">{booking.eventName} · {format.format(new Date(booking.startsAt))}</p>
								{booking.otherGuests.length > 0 && <p className="text-xs text-fg-muted">{t("booking.bookingsOtherGuests", { guests: booking.otherGuests.join(", ") })}</p>}
								{booking.notes && <p className="line-clamp-2 whitespace-pre-wrap text-xs text-fg-muted">{booking.notes}</p>}
							</div>
							{booking.status === "cancelled" ? (
								<Badge variant="secondary">{t("booking.bookingCancelled")}</Badge>
							) : new Date(booking.endsAt) > new Date() ? (
								<Button type="button" variant="outline" size="sm" disabled={busyId === booking.id} onClick={() => void cancel(booking)}>{t("booking.cancelBooking")}</Button>
							) : null}
						</ListRow>
					))}
				</List>
			)}
		</section>
	);
}
