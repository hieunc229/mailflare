import { definePlugin } from "@mailflare/plugin-sdk";


/**
 * The Drive app. Its handlers and screens live in this package (`./routes`, `./pages`); what it does when the system fires an
 * event or a timer is registered here. The system calls these only while the app is built, on and has what it requires.
 */
export default definePlugin({
	id: "app-drive",
	version: "1.0.0",
	mailflare: ">=0.5.0",
	name: "Drive",
	description: "Files, folders, sharing and previews.",
	capabilities: [],
	registers: {
		"app.jobs": [
			{ id: "drive-trash-retention", name: "Drive trash retention", schedule: "daily", run: async ({ env, now }) => (await import("@mailflare/plugin-sdk/host/lib/drive/retention")).runDriveTrashRetention(env as CloudflareEnv, now) },
		],
		"data.cleanup": [{ id: "drive-objects", run: async ({ env }) => (await import("@mailflare/plugin-sdk/host/lib/accounts/app-cleanup")).cleanupAllDriveData(env as CloudflareEnv) }],
		"account.events": [
			{ id: "drive-files", event: "user.deleted", handler: async ({ env, userId }) => (await import("@mailflare/plugin-sdk/host/lib/accounts/app-cleanup")).cleanupDriveData(env as CloudflareEnv, userId) },
			{ id: "drive-transfer", event: "user.transferred", handler: async ({ env, userId, fromName, toUserId }) => (await import("@mailflare/plugin-sdk/host/lib/accounts/app-cleanup")).transferDriveData(env as CloudflareEnv, userId, fromName ?? "", toUserId!) },
		],
	},
});
