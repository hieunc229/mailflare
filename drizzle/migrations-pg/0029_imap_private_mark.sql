-- Who may see a UID, recorded when the UID is assigned: NULL for everyone, a user id for the owner of a private draft (an empty string when the row has no owner, so nobody). Views read it instead of the live row, so visibility changes only inside sync batches.
ALTER TABLE "imap_uids" ADD COLUMN "private_user_id" text;
--> statement-breakpoint
ALTER TABLE "imap_expunged" ADD COLUMN "private_user_id" text;
--> statement-breakpoint
UPDATE "imap_uids" SET "private_user_id" = (SELECT COALESCE("messages"."user_id", '') FROM "messages" WHERE "messages"."id" = "imap_uids"."message_id" AND "messages"."mailbox_id" = "imap_uids"."mailbox_id" AND "messages"."private_draft") WHERE EXISTS (SELECT 1 FROM "messages" WHERE "messages"."id" = "imap_uids"."message_id" AND "messages"."mailbox_id" = "imap_uids"."mailbox_id" AND "messages"."private_draft");
--> statement-breakpoint
-- Marks written into content_hash before this column existed.
UPDATE "imap_uids" SET "content_hash" = NULL WHERE "content_hash" = 'private';
