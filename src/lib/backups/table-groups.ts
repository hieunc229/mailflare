import type { BackupTableGroupId, DatabaseBackupTable } from "./types";
import { groupOfAppTable } from "./tables";
import { appOwnedTables } from "@/lib/plugins/owned-tables-utils";
import { listBackupTables } from "./tables";

const CORE_TABLE_GROUPS: { id: BackupTableGroupId; label: string; tables: DatabaseBackupTable[] }[] = [
	{ id: "accounts", label: "Accounts and mailboxes", tables: ["users", "user_compose_preferences", "domains", "primary_domain", "domain_tracking_hosts", "email_suppressions", "domain_deliverability", "mailboxes", "mailbox_access", "mailbox_aliases", "contacts", "contact_details", "dav_collections", "dav_cards", "api_keys", "mcp_key_mailboxes", "sessions", "password_reset_tokens", "mfa_recovery_codes", "login_challenges", "passkey_credentials"] },
	{ id: "mail", label: "Mail and related data", tables: ["folders", "conversation_labels", "mailbox_promotion_settings", "mailbox_sender_preferences", "messages", "message_attachments", "shared_attachment_links", "outbound_jobs", "message_tracking", "message_opens", "follow_ups", "conversation_notes", "email_templates", "calendar_events", "dav_calendar_objects", "calendar_event_overrides", "calendar_occurrence_responses", "calendar_invite_tombstones", "booking_events", "booking_confirmation_templates", "bookings", "auto_reply_deliveries", "spam_token_stats", "spam_reputation", "spam_feedback"] },
	{ id: "automation", label: "Routing and webhooks", tables: ["routing_rules", "webhooks", "webhook_deliveries"] },
	{ id: "assistant", label: "Assistant and AI usage", tables: ["mailbox_agent_settings", "agent_conversations", "agent_chat_messages", "mcp_credentials", "agent_jobs", "agent_draft_metadata", "agent_send_approvals", "ai_usage"] },
	{ id: "drive", label: "Drive uploads and shares", tables: ["drive_items", "drive_upload_parts", "drive_shares"] },
	{ id: "system", label: "App settings and history", tables: ["audit_logs", "backup_settings", "backups", "app_settings", "deliverability_reports", "dmarc_daily_stats", "tls_daily_stats", "deliverability_alerts", "license_settings", "plugin_states", "plugin_records", "meeting_links"] },
];

/** The core groups plus, in the group named for its app, every table an app claims in its manifest. */
export const BACKUP_TABLE_GROUPS: { id: BackupTableGroupId; label: string; tables: DatabaseBackupTable[] }[] = (() => {
	const owned = appOwnedTables();
	const backed = listBackupTables(owned);
	return CORE_TABLE_GROUPS.map((group) => ({
		...group,
		// The core lists keep the tables no app owns; an app's tables come from its manifest.
		tables: [...group.tables.filter((table) => !owned.has(table) && backed.includes(table)), ...backed.filter((table) => groupOfAppTable(table) === group.id)],
	}));
})();

export function getSelectedBackupTables(excludedGroups: BackupTableGroupId[]): Set<DatabaseBackupTable> {
	const excluded = new Set(excludedGroups);
	return new Set(BACKUP_TABLE_GROUPS.filter((group) => !excluded.has(group.id)).flatMap((group) => group.tables));
}

export function parseExcludedBackupTableGroups(value: string): BackupTableGroupId[] {
	try {
		const parsed: unknown = JSON.parse(value);
		if (!Array.isArray(parsed)) return [];
		const known = new Set(BACKUP_TABLE_GROUPS.map((group) => group.id));
		return parsed.filter((group): group is BackupTableGroupId => typeof group === "string" && known.has(group as BackupTableGroupId));
	} catch {
		return [];
	}
}
