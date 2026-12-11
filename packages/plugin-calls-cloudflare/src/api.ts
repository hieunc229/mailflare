/*
 * The few RealtimeKit REST calls this provider makes (https://developers.cloudflare.com/api/realtime/kit/).
 * Every call goes through the `fetch` the host hands over, which only reaches api.cloudflare.com.
 */
import type { CloudflareVideoConfig } from "./config";

export type VideoFetch = (input: string, init?: RequestInit) => Promise<Response>;

export const API_HOST = "api.cloudflare.com";

type Envelope<T> = { success?: boolean; data?: T; result?: T; errors?: { code?: number; message?: string }[]; error?: { code?: number; message?: string } };

/** A Cloudflare answer that was not a success, with a message an admin can act on. */
export class CloudflareVideoError extends Error {
	constructor(message: string, readonly status: number) {
		super(message);
	}
}

const accountBase = (accountId: string) => `https://${API_HOST}/client/v4/accounts/${encodeURIComponent(accountId)}/realtime/kit`;
const base = (config: CloudflareVideoConfig) => `${accountBase(config.accountId)}/${encodeURIComponent(config.appId)}`;

function explain(status: number, body: Envelope<unknown> | null): string {
	const detail = body?.error?.message ?? body?.errors?.[0]?.message;
	if (status === 401 || status === 403) return `Cloudflare refused the token${detail ? ` (${detail})` : ""}. The token needs the "Realtime" or "Realtime Admin" permission on this account.`;
	if (status === 404) return `Cloudflare could not find the RealtimeKit app or meeting${detail ? ` (${detail})` : ""}. Check CF_ACCOUNT_ID and the RealtimeKit app chosen in Admin → System → Calls (or CF_VIDEO_APP_ID).`;
	if (status === 429) return "Cloudflare is limiting requests. Try again in a minute.";
	return `Cloudflare answered ${status}${detail ? `: ${detail}` : ""}`;
}

async function request<T>(fetcher: VideoFetch, token: string, url: string, init: { method: string; body?: unknown }): Promise<T> {
	const response = await fetcher(url, {
		method: init.method,
		headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
		body: init.body === undefined ? undefined : JSON.stringify(init.body),
	});
	const body = (await response.json().catch(() => null)) as Envelope<T> | null;
	if (!response.ok || body?.success === false) throw new CloudflareVideoError(explain(response.status, body), response.status);
	// Some calls (kick-all) answer with no data; the callers that need a field check for it themselves.
	return (body?.data ?? body?.result ?? {}) as T;
}

const call = <T>(fetcher: VideoFetch, config: CloudflareVideoConfig, path: string, init: { method: string; body?: unknown }) => request<T>(fetcher, config.token, `${base(config)}${path}`, init);

export type RealtimeApp = { id: string; name: string };
type Account = { accountId: string; token: string };

/** The RealtimeKit apps of the account, newest first (at most 100). */
export async function listApps(fetcher: VideoFetch, account: Account): Promise<RealtimeApp[]> {
	const data = await request<unknown>(fetcher, account.token, `${accountBase(account.accountId)}/apps?per_page=100`, { method: "GET" });
	const rows = Array.isArray(data) ? data : Array.isArray((data as { apps?: unknown[] })?.apps) ? (data as { apps: unknown[] }).apps : [];
	return rows.flatMap((row) => {
		const app = row as { id?: unknown; name?: unknown };
		return typeof app.id === "string" ? [{ id: app.id, name: typeof app.name === "string" ? app.name : app.id }] : [];
	});
}

/** A new RealtimeKit app. It is empty and free until meetings are held in it. */
export async function createApp(fetcher: VideoFetch, account: Account, name: string): Promise<RealtimeApp> {
	const data = await request<{ app?: { id?: string; name?: string } }>(fetcher, account.token, `${accountBase(account.accountId)}/apps`, { method: "POST", body: { name } });
	if (!data.app?.id) throw new CloudflareVideoError("Cloudflare did not return an app id", 502);
	return { id: data.app.id, name: data.app.name ?? name };
}

/** A new, empty meeting. It costs nothing until people are in it. */
export async function createMeeting(fetcher: VideoFetch, config: CloudflareVideoConfig, title: string): Promise<{ id: string }> {
	const meeting = await call<{ id?: string }>(fetcher, config, "/meetings", { method: "POST", body: { title: title.slice(0, 200) } });
	if (!meeting.id) throw new CloudflareVideoError("Cloudflare did not return a meeting id", 502);
	return { id: meeting.id };
}

/** One guest's pass into a meeting. The returned token works for that guest only; never reuse it for another. */
export async function addParticipant(fetcher: VideoFetch, config: CloudflareVideoConfig, meetingId: string, guest: { customId: string; name: string; preset: string }): Promise<{ authToken: string }> {
	const participant = await call<{ token?: string }>(fetcher, config, `/meetings/${encodeURIComponent(meetingId)}/participants`, {
		method: "POST",
		body: { custom_participant_id: guest.customId, preset_name: guest.preset, name: guest.name },
	});
	if (!participant.token) throw new CloudflareVideoError("Cloudflare did not return a join token", 502);
	return { authToken: participant.token };
}

/** The app's presets, so a missing or misspelled preset is reported before a guest hits it. */
export async function listPresets(fetcher: VideoFetch, config: CloudflareVideoConfig): Promise<{ name: string; viewType: string | null }[]> {
	const data = await call<unknown>(fetcher, config, "/presets", { method: "GET" });
	const rows = Array.isArray(data) ? data : Array.isArray((data as { presets?: unknown[] })?.presets) ? (data as { presets: unknown[] }).presets : [];
	return rows.flatMap((row) => {
		const preset = row as { name?: unknown; config?: { view_type?: unknown } };
		return typeof preset.name === "string" ? [{ name: preset.name, viewType: typeof preset.config?.view_type === "string" ? preset.config.view_type : null }] : [];
	});
}

/** Turns a meeting off: the service refuses new guests for an `INACTIVE` meeting. Safe to repeat; a meeting that is already gone is fine. */
export async function deactivateMeeting(fetcher: VideoFetch, config: CloudflareVideoConfig, meetingId: string): Promise<void> {
	try {
		await call<unknown>(fetcher, config, `/meetings/${encodeURIComponent(meetingId)}`, { method: "PATCH", body: { status: "INACTIVE" } });
	} catch (error) {
		if (error instanceof CloudflareVideoError && error.status === 404) return;
		throw error;
	}
}

/** Sends everyone in the meeting's live session out. There is no "end meeting" call: with nobody inside, the session ends by itself. */
export async function kickAll(fetcher: VideoFetch, config: CloudflareVideoConfig, meetingId: string): Promise<void> {
	try {
		await call<unknown>(fetcher, config, `/meetings/${encodeURIComponent(meetingId)}/active-session/kick-all`, { method: "POST", body: {} });
	} catch (error) {
		// No live session (404) means nobody is there to remove.
		if (error instanceof CloudflareVideoError && (error.status === 404 || error.status === 400)) return;
		throw error;
	}
}
