import type { VideoHost, VideoProvider } from "@mailflare/plugin-sdk/video";
import { and, eq, like, lt, ne } from "drizzle-orm";
import { getDb } from "@/db";
import { meetingLinks } from "@/db/schema";
import { isAppAvailable } from "@/lib/apps/availability";
import { newId } from "@/lib/ids";
import { findPlugin } from "@/lib/plugins/host";
import { videoProviders } from "@/plugins/generated-video";
import { createPluginSettings } from "@/lib/plugins/settings";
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
	/** Video on for this room (the default), or a call with audio only. Chosen by whoever creates the room. */
	video?: boolean;
};

function hostFor(env: CloudflareEnv, provider: VideoProvider): VideoHost {
	const source = env as unknown as Record<string, string | undefined>;
	const plugin = provider.pluginId ? findPlugin(provider.pluginId) : undefined;
	return {
		env: Object.freeze(Object.fromEntries(provider.env.map((name) => [name, source[name]]))),
		fetch: allowedFetch(provider.allowedHosts, fetch),
		settings: async () => (plugin ? createPluginSettings(env, plugin).get().catch(() => ({})) : {}),
	};
}

/** Whether Calendar may offer "Add video call": the app is on and a provider in this build was chosen. */
export async function videoCallsReady(env: CloudflareEnv): Promise<boolean> {
	if (!(await isAppAvailable(env, "app-calls"))) return false;
	return !!chosenProvider(videoProviders, await getChosenVideoProvider(env));
}

/**
 * `meetings.v1.ensureLink`: the room for an event. Asking again with the same `requestId` returns the same room,
 * even when the first call timed out after the provider made it. Throws `MeetingError`; on a provider failure the
 * row stays `failed` and the same call may be repeated.
 */
export async function ensureMeetingLink(env: CloudflareEnv, input: EnsureLinkInput): Promise<MeetingLink> {
	if (!MEETING_REQUEST_ID.test(input.requestId)) throw new MeetingError("requestId must be 8 to 100 letters, digits, - or _", "bad_request");
	if (!(await isAppAvailable(env, "app-calls"))) throw new MeetingError("Calls are not available", "unavailable");
	const provider = chosenProvider(videoProviders, await getChosenVideoProvider(env));
	if (!provider) throw new MeetingError("No video provider is chosen. An administrator chooses one in Admin → System → Calls.", "no_provider");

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
		const room = await owner.ensureRoom(hostFor(env, owner), { requestId: input.requestId, title: input.title, startsAt: input.startsAt, endsAt: input.endsAt, video: input.video !== false });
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

/** The provider closes a room: everyone inside leaves and the link stops working. A failing provider is only logged. */
async function closeRoom(env: CloudflareEnv, row: { provider: string; providerRoomId: string | null }): Promise<void> {
	const provider = videoProviders.find((candidate) => candidate.provider === row.provider);
	if (provider?.cancelRoom && row.providerRoomId) await provider.cancelRoom(hostFor(env, provider), { providerRoomId: row.providerRoomId }).catch((error) => console.error("Closing a call room failed", error));
}

/** Deletes one of the account's rooms: the row is kept as `cancelled` (so the history stays) and the link stops working. False when it is not theirs. */
export async function deleteMeeting(env: CloudflareEnv, userId: string, meetingId: string): Promise<boolean> {
	const db = getDb(env);
	const [row] = await db.select().from(meetingLinks).where(and(eq(meetingLinks.id, meetingId), eq(meetingLinks.userId, userId))).limit(1);
	if (!row) return false;
	if (row.status !== "cancelled") {
		await db.update(meetingLinks).set({ status: "cancelled", updatedAt: new Date() }).where(eq(meetingLinks.id, row.id));
		await closeRoom(env, row);
	}
	return true;
}

/** A call started "now" keeps its link for a week, like a meeting link that people may reuse; then it is closed. Event rooms belong to their event and are left alone. */
export const INSTANT_ROOM_DAYS = 7;

/** Deletes the account's instant rooms older than `INSTANT_ROOM_DAYS`. Called when the list is read, so no job is needed. At most 20 per call. */
export async function expireInstantRooms(env: CloudflareEnv, userId: string, now = new Date()): Promise<number> {
	const db = getDb(env);
	const limit = new Date(now.getTime() - INSTANT_ROOM_DAYS * 24 * 60 * 60 * 1000);
	const rows = await db.select().from(meetingLinks).where(and(eq(meetingLinks.userId, userId), ne(meetingLinks.status, "cancelled"), like(meetingLinks.eventId, "instant:%"), lt(meetingLinks.createdAt, limit))).limit(20);
	for (const row of rows) {
		await db.update(meetingLinks).set({ status: "cancelled", updatedAt: now }).where(eq(meetingLinks.id, row.id));
		await closeRoom(env, row);
	}
	return rows.length;
}

/** Marks that an event's invitations wait for its room (or no longer do). */
export async function holdMeetingInvites(env: CloudflareEnv, userId: string, requestId: string, held: boolean): Promise<void> {
	await getDb(env).update(meetingLinks).set({ invitesHeld: held, updatedAt: new Date() }).where(and(eq(meetingLinks.userId, userId), eq(meetingLinks.requestId, requestId)));
}
