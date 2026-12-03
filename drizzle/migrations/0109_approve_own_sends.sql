ALTER TABLE `api_keys` ADD `can_approve_own_sends` integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "agent_draft_metadata" ADD COLUMN "creator_mcp_key_id" text;
