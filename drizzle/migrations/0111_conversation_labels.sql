CREATE TABLE `conversation_labels` (
	`id` text PRIMARY KEY NOT NULL,
	`folder_id` text NOT NULL,
	`mailbox_id` text NOT NULL,
	`thread_key` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`folder_id`) REFERENCES `folders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`mailbox_id`) REFERENCES `mailboxes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `conversation_labels_folder_thread_idx` ON `conversation_labels` (`folder_id`,`thread_key`);
--> statement-breakpoint
CREATE INDEX `conversation_labels_mailbox_thread_idx` ON `conversation_labels` (`mailbox_id`,`thread_key`);
--> statement-breakpoint
INSERT INTO `conversation_labels` (`id`, `folder_id`, `mailbox_id`, `thread_key`, `created_at`)
SELECT 'clbl_' || min(`id`), `folder_id`, `mailbox_id`, coalesce(`thread_id`, `id`), cast(strftime('%s','now') as integer)
FROM `messages`
WHERE `folder_id` IS NOT NULL AND `mailbox_id` IS NOT NULL
GROUP BY `folder_id`, `mailbox_id`, coalesce(`thread_id`, `id`);
--> statement-breakpoint
UPDATE `messages` SET `folder_id` = NULL WHERE `folder_id` IS NOT NULL;
