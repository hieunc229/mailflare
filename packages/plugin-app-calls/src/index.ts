import { definePlugin } from "@mailflare/plugin-sdk";

/**
 * The Calls app: meeting rooms and the `meetings` service other apps ask for a link. It starts off, and a
 * room is only made once an admin has chosen a video provider. Rooms are stored in core's `meeting_links` table.
 */
export default definePlugin({
	id: "app-calls",
	version: "1.0.0",
	mailflare: ">=0.5.0",
	name: "Calls",
	description: "Voice and video calls.",
	capabilities: [],
	registers: {
		"setup.checks": [
			{
				id: "provider",
				title: "Video provider",
				// Core answers whether one is chosen; this entry only exists so the app shows a line on the check page.
				run: () => ({ status: "ok", message: "Choose a video provider in Admin → System → Calls to add links to events." }),
			},
		],
	},
});
