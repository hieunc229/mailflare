import { appOwnedTables, ownerOfTable } from "@/lib/plugins/owned-tables-utils";

/**
 * Order tables are restored in (foreign keys point backwards). It only orders: which tables a backup holds comes from
 * the system list below and from each app's `mailflare.tables`, so an app table the order does not name goes last.
 */
const RESTORE_ORDER = ["users", "user_compose_preferences", "domains", "primary_domain", "domain_tracking_hosts", "email_suppressions", "domain_deliverability", "mailboxes", "mailbox_access", "contacts", "contact_details", "dav_collections", "dav_cards", "folders", "conversation_labels", "mailbox_promotion_settings", "mailbox_sender_preferences", "api_keys", "messages", "message_attachments", "shared_attachment_links", "outbound_jobs", "message_tracking", "message_opens", "follow_ups", "conversation_notes", "routing_rules", "webhooks", "webhook_deliveries", "sessions", "audit_logs", "backup_settings", "backups", "app_settings", "deliverability_reports", "dmarc_daily_stats", "tls_daily_stats", "deliverability_alerts", "license_settings", "email_templates", "calendar_events", "dav_calendar_objects", "calendar_event_overrides", "calendar_occurrence_responses", "calendar_invite_tombstones", "booking_events", "booking_confirmation_templates", "bookings", "auto_reply_deliveries", "spam_token_stats", "spam_reputation", "spam_feedback", "mailbox_aliases", "password_reset_tokens", "mfa_recovery_codes", "login_challenges", "passkey_credentials", "mailbox_agent_settings", "agent_conversations", "agent_chat_messages", "mcp_credentials", "agent_jobs", "agent_draft_metadata", "agent_send_approvals", "mcp_key_mailboxes", "ai_usage", "drive_items", "drive_upload_parts", "drive_shares", "plugin_states", "plugin_records", "meeting_links"];

/** Derived by database triggers or rebuilt at start, so an app can own them while a backup never carries them. */
export const DERIVED_APP_TABLES = ["jmap_change_floor", "jmap_changes", "jmap_mailbox_revisions", "jmap_query_cache", "message_action_undo_claims"];

/**
 * Core tables that a database may still lack because the migration that creates them is newer than the backup format.
 * (Tables an app owns are always optional: the app may be off, or its data removed.)
 */
export const CORE_LATER_TABLES = ["primary_domain", "domain_tracking_hosts", "message_tracking", "message_opens", "user_compose_preferences", "dav_collections", "email_suppressions", "domain_deliverability", "deliverability_reports", "dmarc_daily_stats", "deliverability_alerts", "tls_daily_stats", "mcp_credentials", "plugin_states", "plugin_records", "passkey_credentials"];

/** Every table a backup holds: the system's (everything in the order that no app owns) and each app's `mailflare.tables`. */
export function listBackupTables(owned: Set<string> = appOwnedTables()): string[] {
	const claimed = [...owned].filter((table) => !DERIVED_APP_TABLES.includes(table)).sort();
	const ordered = RESTORE_ORDER.filter((table) => !owned.has(table) || claimed.includes(table));
	return [...ordered, ...claimed.filter((table) => !RESTORE_ORDER.includes(table))];
}

/** Whether the database may lack this table without the backup being unusable (pending migration, or an app that is off). */
export function isLaterTable(table: string, owned: Set<string> = appOwnedTables()): boolean {
	return CORE_LATER_TABLES.includes(table) || owned.has(table);
}

/** Group an app's tables join in the backup screen (what the admin can leave out). */
const APP_GROUP: Record<string, "accounts" | "mail" | "drive" | "system"> = { "app-email": "mail", "app-calendar": "mail", "app-booking": "mail", "app-contacts": "accounts", "app-drive": "drive", "app-video-calls": "system" };
export function groupOfAppTable(table: string): "accounts" | "mail" | "drive" | "system" | null {
	const owner = ownerOfTable(table);
	return owner ? (APP_GROUP[owner] ?? "system") : null;
}
