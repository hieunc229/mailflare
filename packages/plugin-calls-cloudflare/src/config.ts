/*
 * What this provider needs from the environment, and the rules for names and addresses. Pure: no network, so the
 * same code answers the room request, the join route and the check on Admin -> System.
 */

export type VideoEnv = Readonly<Record<string, string | undefined>>;

/** What an admin saved in Admin -> System -> Calls. Only used when the matching variable is not set. */
export type SavedSettings = { appId?: unknown } | null | undefined;

export type CloudflareVideoConfig = {
	accountId: string;
	token: string;
	appId: string;
	/** The preset guests get in a video call; null means "pick one from the app's presets". */
	preset: string | null;
	/** The audio-only preset for calls without video; null means the video preset is used and only the screen limits video. */
	callPreset: string | null;
	/** Signs join links, so a guest cannot turn a call into a video call by editing the address. */
	secret: string;
	/** The address guests open, for example https://mail.example.com. */
	origin: string;
};

/** The variables this provider reads. `CF_VIDEO_TOKEN` wins over `CF_TOKEN`, so video can use a narrower token. */
export const VIDEO_ENV = ["CF_ACCOUNT_ID", "CF_VIDEO_TOKEN", "CF_TOKEN", "CF_VIDEO_APP_ID", "CF_VIDEO_PRESET", "CF_CALL_PRESET", "CF_VIDEO_SECRET", "APP_URL"];

const clean = (value: string | undefined): string => value?.trim() ?? "";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A RealtimeKit app id (a UUID). */
export const isAppId = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

/** The RealtimeKit app: the variable wins, else the one an admin chose or created on the Calls settings page. */
export function appIdFrom(env: VideoEnv, saved?: SavedSettings): string {
	const fromEnv = clean(env.CF_VIDEO_APP_ID);
	if (fromEnv) return fromEnv;
	return typeof saved?.appId === "string" && UUID.test(saved.appId.trim()) ? saved.appId.trim() : "";
}

/** The account and token alone, enough to list and create RealtimeKit apps. */
export function readAccount(env: VideoEnv): { accountId: string; token: string } {
	const accountId = clean(env.CF_ACCOUNT_ID);
	const token = clean(env.CF_VIDEO_TOKEN) || clean(env.CF_TOKEN);
	const missing = [...(accountId ? [] : ["CF_ACCOUNT_ID"]), ...(token ? [] : ["CF_VIDEO_TOKEN (or CF_TOKEN)"])];
	if (missing.length) throw new Error(`Cloudflare video is not set up. Missing: ${missing.join(", ")}.`);
	return { accountId, token };
}

/** The variables still missing, named so an admin can act on them. Empty when the provider is ready to use. */
export function missingSettings(env: VideoEnv, saved?: SavedSettings): string[] {
	const missing: string[] = [];
	if (!clean(env.CF_ACCOUNT_ID)) missing.push("CF_ACCOUNT_ID");
	if (!clean(env.CF_VIDEO_TOKEN) && !clean(env.CF_TOKEN)) missing.push("CF_VIDEO_TOKEN (or CF_TOKEN)");
	if (!appIdFrom(env, saved)) missing.push("CF_VIDEO_APP_ID (or choose an app in Admin → System → Calls)");
	if (!originOf(env.APP_URL)) missing.push("APP_URL");
	return missing;
}

/** True when none of the provider's own settings is set: it is simply not in use. */
export function isUnconfigured(env: VideoEnv, saved?: SavedSettings): boolean {
	return !clean(env.CF_VIDEO_TOKEN) && !appIdFrom(env, saved) && !clean(env.CF_VIDEO_PRESET) && !clean(env.CF_CALL_PRESET);
}

/** Guests need a secure address: browsers only allow camera and microphone on https (or localhost). */
export function originOf(value: string | undefined): string | null {
	const text = clean(value);
	if (!text) return null;
	try {
		const url = new URL(text);
		const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
		if (url.protocol !== "https:" && !(local && url.protocol === "http:")) return null;
		return url.origin;
	} catch {
		return null;
	}
}

/** The settings, or a message that names what is missing. */
export function readConfig(env: VideoEnv, saved?: SavedSettings): CloudflareVideoConfig {
	const missing = missingSettings(env, saved);
	if (missing.length) throw new Error(`Cloudflare video is not set up. Missing: ${missing.join(", ")}.`);
	return {
		accountId: clean(env.CF_ACCOUNT_ID),
		token: clean(env.CF_VIDEO_TOKEN) || clean(env.CF_TOKEN),
		appId: appIdFrom(env, saved),
		preset: clean(env.CF_VIDEO_PRESET) || null,
		callPreset: clean(env.CF_CALL_PRESET) || null,
		// A secret of its own keeps old links working after the API token is changed.
		secret: clean(env.CF_VIDEO_SECRET) || clean(env.CF_VIDEO_TOKEN) || clean(env.CF_TOKEN),
		origin: originOf(env.APP_URL) as string,
	};
}

/** A RealtimeKit meeting id. Anything else never reaches Cloudflare. */
export function isMeetingId(value: unknown): value is string {
	return typeof value === "string" && UUID.test(value);
}

/** The address every guest opens. The meeting id is a random UUID that only the invitation carries, and the signature fixes whether the call has video. */
export function joinUrlFor(origin: string, meetingId: string, mode: CallMode, signature: string): string {
	return `${origin}/calls/${meetingId.toLowerCase()}?m=${mode === "video" ? "v" : "a"}&s=${signature}`;
}

export type CallMode = "video" | "audio";

/** What the address says; anything unclear is a call without video, the safe side. */
export function modeFromParam(value: string | null | undefined): CallMode {
	return value === "v" ? "video" : "audio";
}

/** A display name guests may give: no control characters, at most 60 characters, never empty. */
export function cleanGuestName(value: unknown): string {
	const text = typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim() : "";
	return (text || "Guest").slice(0, 60);
}

/** Picks the preset guests get. An explicit name must exist; otherwise the first that looks like a participant preset. */
export function pickPreset(wanted: string | null, presets: { name: string; viewType?: string | null }[]): string {
	const names = presets.map((preset) => preset.name);
	if (wanted) {
		if (names.includes(wanted)) return wanted;
		throw new Error(`The preset "${wanted}" (CF_VIDEO_PRESET) does not exist in this RealtimeKit app. It has: ${names.join(", ") || "none"}.`);
	}
	const group = presets.filter((preset) => !preset.viewType || preset.viewType === "GROUP_CALL");
	const found = group.find((preset) => /^group[_-]call[_-]participant$/i.test(preset.name)) ?? group.find((preset) => /participant|guest/i.test(preset.name));
	if (found) return found.name;
	throw new Error(`No participant preset was found in this RealtimeKit app. Set CF_VIDEO_PRESET to one of: ${names.join(", ") || "(the app has no presets; create one in the Cloudflare dashboard)"}.`);
}
