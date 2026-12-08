CREATE INDEX `messages_starred_idx` ON `messages` (`mailbox_id`,`starred`,`created_at` DESC,`id` DESC);
--> statement-breakpoint
DROP INDEX IF EXISTS `messages_thread_idx`;
--> statement-breakpoint
CREATE INDEX `messages_thread_idx` ON `messages` (`mailbox_id`,`thread_id`,`id`);
