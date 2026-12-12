import { definePlugin } from "@mailflare/plugin-sdk";


/**
 * The Email app. Its handlers and screens live in this package (`./routes`, `./pages`); what it does when the system fires an
 * event or a timer is registered here. The system calls these only while the app is built, on and has what it requires.
 */
export default definePlugin({
	id: "app-email",
	version: "1.0.0",
	mailflare: ">=0.5.0",
	name: "Email",
	description: "Mailboxes, sending and receiving, the inbox, composer and mail settings.",
	capabilities: [],
	registers: {
		tools: async () => (await import("./tools")).emailTools,
		"app.badge": async (ctx) => (await import("./system/lib/email/badge")).unreadInboxCount(ctx),
		"app.jobs": [
			{ id: "trash-retention", name: "Trash retention", schedule: "frequent", run: async ({ env, now }) => (await import("./system/lib/email/trash-retention")).runTrashRetention(env as CloudflareEnv, now) },
			{ id: "follow-up-reminders", name: "Follow-up reminders", schedule: "frequent", run: async ({ env, now }) => (await import("@mailflare/plugin-sdk/host/lib/follow-ups/service")).runFollowUpReminders(env as CloudflareEnv, now) },
			{ id: "undo-claim-prune", name: "Undo claim prune", schedule: "frequent", run: async ({ env, now }) => (await import("@mailflare/plugin-sdk/host/lib/messages/actions/claims")).pruneExpiredMessageActionUndoClaims(env as CloudflareEnv, now) },
			// Its daily row budget assumes one run per five minutes.
			{ id: "promotions-backfill", name: "Promotions backfill", schedule: "spaced", run: async ({ env, now }) => (await import("./system/lib/promotions/backfill")).runPromotionsBackfill(env as CloudflareEnv, now) },
			{ id: "jmap-change-retention", name: "JMAP change retention", schedule: "daily", run: async ({ env, now }) => (await import("./jmap/changes")).runJmapChangeRetention(env as CloudflareEnv, now) },
			{ id: "raw-mail-sweep", name: "Raw mail sweep", schedule: "daily", run: async ({ env, now }) => (await import("./system/lib/email/raw-sweeper")).sweepOrphanedRawMail(env as CloudflareEnv, now) },
			{ id: "jmap-query-cache-prune", name: "JMAP query cache prune", schedule: "daily", run: async ({ env, now }) => (await import("./jmap/query-cache-store")).pruneJmapQueryCache(env as CloudflareEnv, now) },
		],
		"data.cleanup": [{ id: "email-files", run: async ({ env }) => (await import("./system/lib/email/data-cleanup")).removeAllMailFiles(env as CloudflareEnv) }],
		"account.events": [
			{ id: "mail-data", event: "user.deleted", handler: async ({ env, userId }) => (await import("@mailflare/plugin-sdk/host/lib/accounts/app-cleanup")).cleanupEmailData(env as CloudflareEnv, userId) },
		],
	},
});
