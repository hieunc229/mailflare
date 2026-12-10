export type BackupScheduleType = "daily" | "weekly" | "monthly";
export type BackupTableGroupId = "accounts" | "mail" | "automation" | "assistant" | "drive" | "system";

export type DatabaseBackupTable = "users" | "domains" | "primary_domain" | "domain_tracking_hosts" | "email_suppressions" | "domain_deliverability" | "mailboxes" | "mailbox_access" | "contacts" | "contact_details" | "dav_collections" | "dav_cards" | "folders" | "conversation_labels" | "mailbox_promotion_settings" | "mailbox_sender_preferences" | "api_keys" | "messages" | "message_attachments" | "shared_attachment_links" | "outbound_jobs" | "message_tracking" | "message_opens" | "follow_ups" | "conversation_notes" | "user_compose_preferences" | "routing_rules" | "webhooks" | "webhook_deliveries" | "sessions" | "audit_logs" | "backup_settings" | "backups" | "app_settings" | "deliverability_reports" | "dmarc_daily_stats" | "tls_daily_stats" | "deliverability_alerts" | "license_settings" | "email_templates" | "calendar_events" | "dav_calendar_objects" | "calendar_event_overrides" | "calendar_occurrence_responses" | "calendar_invite_tombstones" | "booking_events" | "booking_confirmation_templates" | "bookings" | "auto_reply_deliveries" | "spam_token_stats" | "spam_reputation" | "spam_feedback" | "mailbox_aliases" | "password_reset_tokens" | "mfa_recovery_codes" | "login_challenges" | "passkey_credentials" | "mailbox_agent_settings" | "agent_conversations" | "agent_chat_messages" | "mcp_credentials" | "agent_jobs" | "agent_draft_metadata" | "agent_send_approvals" | "mcp_key_mailboxes" | "ai_usage" | "drive_items" | "drive_upload_parts" | "drive_shares" | "plugin_states" | "plugin_records" | "meeting_links";
export type DatabaseRecord = Record<string, string | number | null>;
export type DatabaseBackupDocument = { format: "mailflare-database-backup"; version: 1 | 2; createdAt: string; includedTables?: DatabaseBackupTable[]; tables: Partial<Record<DatabaseBackupTable, DatabaseRecord[]>>; };


export type RestoreOptions = {
	bucket: R2Bucket;
	now?: Date;
	maxQueries?: number;
	onSafetyBackup?: (key: string) => Promise<void>;
};

export type RestoreResult = { safetyBackupKey: string };
