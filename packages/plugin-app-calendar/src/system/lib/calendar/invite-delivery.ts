import { isEmailAppOn } from "@mailflare/plugin-sdk/host/lib/apps/mail-app";

/**
 * Sends one message per attendee and returns the addresses that failed, so a saved event is never reported as a failed request.
 * With the Email app off nothing is sent (owner, 2026-12-11): the event is saved and no address counts as failed.
 */
export async function sendToAttendees(env: CloudflareEnv, attendees: string[], send: (to: string) => Promise<unknown>): Promise<string[]> {
	if (!(await isEmailAppOn(env))) return [];
	const results = await Promise.allSettled(attendees.map((to) => send(to)));
	const failed: string[] = [];
	results.forEach((result, index) => {
		if (result.status !== "rejected") return;
		failed.push(attendees[index]);
		console.warn(`Calendar invitation to ${attendees[index]} failed:`, result.reason instanceof Error ? result.reason.message : result.reason);
	});
	return failed;
}
