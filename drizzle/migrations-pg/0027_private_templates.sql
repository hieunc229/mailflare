-- Templates are private to their author. Tell JMAP readers of the mailbox they are gone, then mark them.
INSERT INTO "jmap_changes" ("mailbox_id", "object_type", "object_id", "thread_id", "change")
SELECT "mailbox_id", 'email', "id", COALESCE("thread_id", "id"), 'hidden' FROM "messages"
WHERE "status" = 'template' AND NOT "private_draft" AND "mailbox_id" IS NOT NULL;
--> statement-breakpoint
UPDATE "messages" SET "private_draft" = true WHERE "status" = 'template';
