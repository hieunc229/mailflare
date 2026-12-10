/** The email a host gets when a guest books. Plain text, English: it is the host's own notice, not the guest's confirmation. */
export function buildHostNotice(input: { eventName: string; guestName: string; guestEmail: string; otherGuests: string[]; notes: string; startsAt: Date; endsAt: Date; timeZone: string }): { subject: string; text: string } {
	const when = new Intl.DateTimeFormat("en", { dateStyle: "full", timeStyle: "short", timeZone: input.timeZone }).format(input.startsAt);
	const until = new Intl.DateTimeFormat("en", { timeStyle: "short", timeZone: input.timeZone }).format(input.endsAt);
	const lines = [`${input.guestName} (${input.guestEmail}) booked ${input.eventName}.`, `When: ${when} to ${until} (${input.timeZone})`];
	if (input.otherGuests.length) lines.push(`Other guests: ${input.otherGuests.join(", ")}`);
	if (input.notes) lines.push("", "Notes:", input.notes);
	return { subject: `New booking: ${input.eventName} with ${input.guestName}`, text: lines.join("\n") };
}
