import type { PluginContext, PluginRoute } from "@mailflare/plugin-sdk";
import { addParticipant, CloudflareVideoError, createApp, listApps, listPresets, type RealtimeApp, type VideoFetch } from "./api";
import { appIdFrom, cleanGuestName, isAppId, isMeetingId, modeFromParam, pickPreset, readAccount, readConfig } from "./config";
import { verifyJoin } from "./link";

const fail = (error: string, status: number) => Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * `POST /api/plugins/calls-cloudflare/join`: gives a guest a pass into a meeting. Public on purpose (guests have no
 * account); the meeting id in the invitation is what lets someone in, and the rate limit keeps guessing pointless.
 * The guest sends the `m` and `s` of the address; a call is a video call only when the signature says so.
 */
async function join({ request }: { request: Request }, ctx: PluginContext): Promise<Response> {
	const body = (await request.json().catch(() => null)) as { meetingId?: unknown; name?: unknown; mode?: unknown; signature?: unknown } | null;
	if (!isMeetingId(body?.meetingId)) return fail("This call link is not valid", 400);
	const fetcher = ctx.http?.fetch as VideoFetch | undefined;
	if (!fetcher || !ctx.env) return fail("Calls are not available", 503);
	try {
		const config = readConfig(ctx.env, await ctx.settings?.get().catch(() => ({})));
		const asked = modeFromParam(typeof body.mode === "string" ? body.mode : null);
		// Anything that does not match the signature is a call without video.
		const mode = asked === "video" && (await verifyJoin(config.secret, body.meetingId, "video", body.signature)) ? "video" : "audio";
		// A named preset skips the lookup; the check on Admin -> System and the room request already proved it exists.
		const presets = config.preset || (mode === "audio" && config.callPreset) ? [] : await listPresets(fetcher, config);
		const preset = mode === "audio" && config.callPreset ? config.callPreset : (config.preset ?? pickPreset(null, presets));
		const { authToken } = await addParticipant(fetcher, config, body.meetingId, { customId: crypto.randomUUID(), name: cleanGuestName(body.name), preset });
		// `video` tells the page whether to offer a camera; with an audio-only preset the service refuses video too.
		return Response.json({ authToken, video: mode === "video" }, { headers: { "Cache-Control": "no-store" } });
	} catch (error) {
		// A guest sees only that the link failed; the reason (token, preset, app) is for the admin and goes to the log.
		console.error("Cloudflare video join failed", error);
		// A deleted room is turned off at Cloudflare, which refuses the guest the same way an unknown one does.
		if (error instanceof CloudflareVideoError && [400, 404, 409, 410].includes(error.status)) return fail("This call could not be found or was deleted. Ask the organizer for a new link.", 404);
		return fail("The call could not be started. Try again in a moment.", 502);
	}
}

type AppsAnswer = { apps: RealtimeApp[]; selected: string | null; fromEnv: boolean };

/** Everything the admin screen needs: the account's apps, the one in use, and whether a variable decides it. */
async function appsAnswer(ctx: PluginContext): Promise<AppsAnswer> {
	const env = ctx.env ?? {};
	const saved = (await ctx.settings?.get().catch(() => ({}))) ?? {};
	const apps = await listApps(ctx.http?.fetch as VideoFetch, readAccount(env));
	return { apps, selected: appIdFrom(env, saved) || null, fromEnv: !!env.CF_VIDEO_APP_ID?.trim() };
}

/** What an admin may be told: our own messages and Cloudflare's, never a stack. */
function adminFailure(error: unknown): Response {
	if (error instanceof CloudflareVideoError) return fail(error.message, error.status === 401 || error.status === 403 ? 403 : 502);
	if (error instanceof Error && error.message.startsWith("Cloudflare video is not set up")) return fail(error.message, 409);
	console.error("Cloudflare video app settings failed", error);
	return fail("Cloudflare could not be reached", 502);
}

const noStore = { "Cache-Control": "no-store" };

/** `GET apps`: the account's RealtimeKit apps and the chosen one. Primary administrator only. */
async function getApps(_input: { request: Request }, ctx: PluginContext): Promise<Response> {
	try {
		return Response.json(await appsAnswer(ctx), { headers: noStore });
	} catch (error) {
		return adminFailure(error);
	}
}

/** `POST apps` `{ name }`: makes a new app at Cloudflare and uses it. */
async function postApp({ request }: { request: Request }, ctx: PluginContext): Promise<Response> {
	const body = (await request.json().catch(() => null)) as { name?: unknown } | null;
	const name = typeof body?.name === "string" ? body.name.trim() : "";
	if (name.length < 1 || name.length > 60) return fail("Give the app a name of 1 to 60 characters", 400);
	if (ctx.env?.CF_VIDEO_APP_ID?.trim()) return fail("CF_VIDEO_APP_ID is set, so the app cannot be changed here. Remove the variable first.", 409);
	try {
		const created = await createApp(ctx.http?.fetch as VideoFetch, readAccount(ctx.env ?? {}), name);
		await ctx.settings?.set({ appId: created.id });
		return Response.json(await appsAnswer(ctx), { status: 201, headers: noStore });
	} catch (error) {
		return adminFailure(error);
	}
}

/** `PUT app` `{ appId }`: uses one of the account's apps (`null` stops using one). Only an app Cloudflare lists is accepted. */
async function putApp({ request }: { request: Request }, ctx: PluginContext): Promise<Response> {
	const body = (await request.json().catch(() => null)) as { appId?: unknown } | null;
	if (body?.appId !== null && !isAppId(body?.appId)) return fail("appId must be an app id, or null", 400);
	if (ctx.env?.CF_VIDEO_APP_ID?.trim()) return fail("CF_VIDEO_APP_ID is set, so the app cannot be changed here. Remove the variable first.", 409);
	try {
		if (body?.appId) {
			const apps = await listApps(ctx.http?.fetch as VideoFetch, readAccount(ctx.env ?? {}));
			if (!apps.some((app) => app.id === body.appId)) return fail("That app is not in this Cloudflare account", 400);
		}
		await ctx.settings?.set({ appId: body?.appId ?? null });
		return Response.json(await appsAnswer(ctx), { headers: noStore });
	} catch (error) {
		return adminFailure(error);
	}
}

export const routes: PluginRoute[] = [
	{ path: "join", method: "POST", public: true, rateLimit: 20, handler: join },
	{ path: "apps", method: "GET", permission: "primary", handler: getApps },
	{ path: "apps", method: "POST", permission: "primary", handler: postApp },
	{ path: "app", method: "PUT", permission: "primary", handler: putApp },
];
