CREATE TABLE `conversation_labels` (
	`id` varchar(191) NOT NULL,
	`folder_id` varchar(191) NOT NULL,
	`mailbox_id` varchar(191) NOT NULL,
	`thread_key` varchar(512) NOT NULL,
	`created_at` bigint NOT NULL,
	CONSTRAINT `conversation_labels_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `conversation_labels` ADD CONSTRAINT `conversation_labels_folder_id_folders_id_fk` FOREIGN KEY (`folder_id`) REFERENCES `folders`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `conversation_labels` ADD CONSTRAINT `conversation_labels_mailbox_id_mailboxes_id_fk` FOREIGN KEY (`mailbox_id`) REFERENCES `mailboxes`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX `conversation_labels_folder_thread_idx` ON `conversation_labels` (`folder_id`,`thread_key`);--> statement-breakpoint
CREATE INDEX `conversation_labels_mailbox_thread_idx` ON `conversation_labels` (`mailbox_id`,`thread_key`);--> statement-breakpoint
INSERT INTO `conversation_labels` (`id`, `folder_id`, `mailbox_id`, `thread_key`, `created_at`)
SELECT concat('clbl_', min(`id`)), `folder_id`, `mailbox_id`, coalesce(`thread_id`, `id`), unix_timestamp()
FROM `messages`
WHERE `folder_id` IS NOT NULL AND `mailbox_id` IS NOT NULL
GROUP BY `folder_id`, `mailbox_id`, coalesce(`thread_id`, `id`);
--> statement-breakpoint
UPDATE `messages` SET `folder_id` = NULL WHERE `folder_id` IS NOT NULL;
