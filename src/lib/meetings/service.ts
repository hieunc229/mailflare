import type { VideoHost, VideoProvider } from "@mailflare/plugin-sdk/video";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { meetingLinks } from "@/db/schema";
import { isAppAvailable } from "@/lib/apps/availability";
import { newId } from "@/lib/ids";
import { videoProviders } from "@/plugins/generated-video";
import { getChosenVideoProvider } from "./settings";
import { allowedFetch, chosenProvider, MEETING_REQUEST_ID, MeetingError } from "./utils";

export type MeetingLink = { meetingId: string; eventId: string; joinUrl: string; provider: string };

export type EnsureLinkInput = {
	userId: string;
	/** The event the room is for. Kept from the first request with this `requestId`, so a retry cannot move it. */
	eventRef: string;
	requestId: string;
	title: string;
	startsAt: Date;
	endsAt: Date;
};

function hostFor(env: CloudflareEnv, provider: VideoProvider): VideoHost {
	const source = env as unknown as Record<string, string | undefined>;
	return { env: Object.freeze(Object.fromEntries(provider.env.map((name) => [name, source[name]]))), fetch: allowedFetch(provider.allowedHosts, fetch) };
}

/** Whether Calendar may offer "Add video call": the app is on and a provider in this build was chosen. */
export async function videoCallsReady(env: CloudflareEnv): Promise<boolean> {
	if (!(await isAppAvailable(env, "app-video-calls"))) return false;
	return !!chosenProvider(videoProviders, await getChosenVideoProvider(env));
}

/**
 * `meetings.v1.ensureLink`: the room for an event. Asking again with the same `requestId` returns the same room,
 * even when the first call timed out after the provider made it. Throws `MeetingError`; on a provider failure the
 * row stays `failed` and the same call may be repeated.
 */
export async function ensureMeetingLink(env: CloudflareEnv, input: EnsureLinkInput): Promise<MeetingLink> {
	if (!MEETING_REQUEST_ID.test(input.requestId)) throw new MeetingError("requestId must be 8 to 100 letters, digits, - or _", "bad_request");
	if (!(await isAppAvailable(env, "app-video-calls"))) throw new MeetingError("Video Calls is not available", "unavailable");
	const provider = chosenProvider(videoProviders, await getChosenVideoProvider(env));
	if (!provider) throw new MeetingError("No video provider is chosen. An administrator chooses one in Video Calls settings.", "no_provider");

	const db = getDb(env);
	const now = new Date();
	// The unique (user, request) key makes the claim atomic: concurrent retries all read the one winner.
	await db.insert(meetingLinks).values({ id: newId("mtg"), userId: input.userId, eventId: input.eventRef, requestId: input.requestId, provider: provider.provider, startsAt: input.startsAt, endsAt: input.endsAt, createdAt: now, updatedAt: now }).onConflictDoNothing();
	const [row] = await db.select().from(meetingLinks).where(and(eq(meetingLinks.userId, input.userId), eq(meetingLinks.requestId, input.requestId))).limit(1);
	if (!row) throw new MeetingError("The meeting could not be saved", "provider_failed");
	if (row.status === "ready" && row.joinUrl) return { meetingId: row.id, eventId: row.eventId, joinUrl: row.joinUrl, provider: row.provider };
	// A request keeps its provider: a room made by one provider is never remade by another after a settings change.
	const owner = videoProviders.find((candidate) => candidate.provider === row.provider) ?? provider;
	try {
		await owner.validate?.(hostFor(env, owner));
		const room = await owner.ensureRoom(hostFor(env, owner), { requestId: input.requestId, title: input.title, startsAt: input.startsAt, endsAt: input.endsAt });
		await db.update(meetingLinks).set({ providerRoomId: room.providerRoomId, joinUrl: room.joinUrl, status: "ready", error: null, updatedAt: new Date() }).where(eq(meetingLinks.id, row.id));
		return { meetingId: row.id, eventId: row.eventId, joinUrl: room.joinUrl, provider: row.provider };
	} catch (error) {
		const message = error instanceof Error ? error.message : "The video provider failed";
		await db.update(meetingLinks).set({ status: "failed", error: message.slice(0, 500), updatedAt: new Date() }).where(eq(meetingLinks.id, row.id));
		throw new MeetingError(message, "provider_failed");
	}
}

/** The meeting made for an event, if any. */
export async function findMeetingForEvent(env: CloudflareEnv, userId: string, eventId: string): Promise<{ meetingId: string; joinUrl: string | null; status: string } | null> {
	const [row] = await getDb(env).select().from(meetingLinks).where(and(eq(meetingLinks.userId, userId), eq(meetingLinks.eventId, eventId))).limit(1);
	return row ? { meetingId: row.id, joinUrl: row.joinUrl, status: row.status } : null;
}

/** The meeting a request already made, so a retried event creation can find the event it made first. */
export async function findMeetingByRequest(env: CloudflareEnv, userId: string, requestId: string): Promise<{ meetingId: string; eventId: string; joinUrl: string | null; status: string } | null> {
	const [row] = await getDb(env).select().from(meetingLinks).where(and(eq(meetingLinks.userId, userId), eq(meetingLinks.requestId, requestId))).limit(1);
	return row ? { meetingId: row.id, eventId: row.eventId, joinUrl: row.joinUrl, status: row.status } : null;
}

/** Cancels an event's meeting. Safe to repeat; a failing provider leaves the row `cancelled` and is only logged. */
export async function cancelMeetingForEvent(env: CloudflareEnv, userId: string, eventId: string): Promise<void> {
	const db = getDb(env);
	const rows = await db.select().from(meetingLinks).where(and(eq(meetingLinks.userId, userId), eq(meetingLinks.eventId, eventId)));
	for (const row of rows) {
		if (row.status === "cancelled") continue;
		await db.update(meetingLinks).set({ status: "cancelled", updatedAt: new Date() }).where(eq(meetingLinks.id, row.id));
		const provider = videoProviders.find((candidate) => candidate.provider === row.provider);
		if (provider?.cancelRoom && row.providerRoomId) await provider.cancelRoom(hostFor(env, provider), { providerRoomId: row.providerRoomId }).catch((error) => console.error("Cancelling a video room failed", error));
	}
}

/** Marks that an event's invitations wait for its room (or no longer do). */
export async function holdMeetingInvites(env: CloudflareEnv, userId: string, requestId: string, held: boolean): Promise<void> {
	await getDb(env).update(meetingLinks).set({ invitesHeld: held, updatedAt: new Date() }).where(and(eq(meetingLinks.userId, userId), eq(meetingLinks.requestId, requestId)));
}
