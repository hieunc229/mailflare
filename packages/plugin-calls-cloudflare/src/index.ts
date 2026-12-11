import { definePlugin } from "@mailflare/plugin-sdk";
import { API_HOST, listPresets, type VideoFetch } from "./api";
import { isUnconfigured, missingSettings, pickPreset, readConfig, VIDEO_ENV } from "./config";
import { routes } from "./routes";

export default definePlugin({
	id: "calls-cloudflare",
	version: "1.0.0",
	mailflare: ">=0.5.0",
	name: "Cloudflare Realtime",
	capabilities: ["env", "http", "settings"],
	settingsSchema: { appId: { type: "string", label: "RealtimeKit app ID (chosen in Admin → System → Calls)" } },
	env: VIDEO_ENV,
	allowedHosts: [API_HOST],
	routes,
	registers: {
		"setup.checks": [
			{
				id: "realtimekit",
				title: "Cloudflare video (RealtimeKit)",
				run: async (ctx) => {
					const env = ctx.env ?? {};
					const saved = (await ctx.settings?.get().catch(() => ({}))) ?? {};
					// Nothing set means the provider is not in use, which is fine; a half-set one is a mistake worth showing.
					if (isUnconfigured(env, saved)) return { status: "ok", message: "Not set up. Only needed to choose Cloudflare Realtime in Admin → System → Calls." };
					const missing = missingSettings(env, saved);
					if (missing.length) return { status: "missing", message: `Missing: ${missing.join(", ")}`, fix: "Set CF_ACCOUNT_ID, CF_VIDEO_TOKEN (or CF_TOKEN) and a secure APP_URL, then choose or create the RealtimeKit app in Admin → System → Calls (or set CF_VIDEO_APP_ID)." };
					try {
						const config = readConfig(env, saved);
						const preset = pickPreset(config.preset, await listPresets(ctx.http?.fetch as VideoFetch, config));
						return { status: "ok", message: `Connected. Guests join with the "${preset}" preset.` };
					} catch (error) {
						return { status: "warning", message: error instanceof Error ? error.message : "Cloudflare could not be reached", fix: "Check the token permission (Realtime or Realtime Admin), CF_ACCOUNT_ID, the RealtimeKit app and CF_VIDEO_PRESET." };
					}
				},
			},
		],
	},
});
