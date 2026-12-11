-- Video rooms made for calendar events by the Video Calls app; see the SQLite twin 0121.
CREATE TABLE `meeting_links` (
	`id` varchar(191) NOT NULL,
	`user_id` varchar(191) NOT NULL,
	`event_id` varchar(191) NOT NULL,
	`request_id` varchar(191) NOT NULL,
	`provider` longtext NOT NULL,
	`provider_room_id` longtext,
	`join_url` longtext,
	`status` varchar(64) NOT NULL DEFAULT 'pending',
	`error` longtext,
	`invites_held` boolean NOT NULL DEFAULT false,
	`starts_at` bigint NOT NULL,
	`ends_at` bigint NOT NULL,
	`created_at` bigint NOT NULL,
	`updated_at` bigint NOT NULL,
	CONSTRAINT `meeting_links_id` PRIMARY KEY(`id`),
	CONSTRAINT `meeting_links_request_idx` UNIQUE(`user_id`,`request_id`)
);
--> statement-breakpoint
ALTER TABLE `meeting_links` ADD CONSTRAINT `meeting_links_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX `meeting_links_event_idx` ON `meeting_links` (`event_id`);
