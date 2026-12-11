import { defineVideoProvider } from "@mailflare/plugin-sdk/video";
import { API_HOST, createMeeting, deactivateMeeting, kickAll, listPresets } from "./api";
import { joinUrlFor, pickPreset, readConfig, VIDEO_ENV } from "./config";
import { signJoin } from "./link";

/**
 * Rooms on Cloudflare RealtimeKit. A meeting is made when a call is created, and its join address is a
 * page of this installation (`/calls/<meeting id>`), because RealtimeKit has no page of its own to send guests to.
 */
export default defineVideoProvider({
	provider: "cloudflare",
	pluginId: "calls-cloudflare",
	name: "Cloudflare Realtime",
	env: VIDEO_ENV,
	allowedHosts: [API_HOST],
	validate: async (host) => {
		const config = readConfig(host.env, await host.settings());
		// Proves the token, account, app and preset in one call, before an invitation goes out with a dead link.
		const presets = await listPresets(host.fetch, config);
		pickPreset(config.preset, presets);
		// An audio-only preset is optional, but when it is named it must exist.
		if (config.callPreset) pickPreset(config.callPreset, presets);
	},
	ensureRoom: async (host, request) => {
		const config = readConfig(host.env, await host.settings());
		// A retry after a timeout can leave one unused meeting at Cloudflare. No link to it was ever handed out, and an
		// empty meeting costs nothing, so the room that is saved is the only one anybody can reach.
		const meeting = await createMeeting(host.fetch, config, request.title || "Meeting");
		const mode = request.video ? "video" : "audio";
		return { providerRoomId: meeting.id, joinUrl: joinUrlFor(config.origin, meeting.id, mode, await signJoin(config.secret, meeting.id, mode)) };
	},
	cancelRoom: async (host, room) => {
		// Closing a room: send everyone out, then turn the meeting off so the link no longer lets anyone in.
		const config = readConfig(host.env, await host.settings());
		await kickAll(host.fetch, config, room.providerRoomId);
		await deactivateMeeting(host.fetch, config, room.providerRoomId);
	},
});
