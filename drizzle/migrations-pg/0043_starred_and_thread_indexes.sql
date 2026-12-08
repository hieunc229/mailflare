CREATE INDEX "messages_starred_idx" ON "messages" USING btree ("mailbox_id","starred","created_at" desc,"id" desc);--> statement-breakpoint
DROP INDEX IF EXISTS "messages_thread_idx";--> statement-breakpoint
CREATE INDEX "messages_thread_idx" ON "messages" USING btree ("mailbox_id","thread_id","id");
