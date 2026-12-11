-- Video rooms made for calendar events by the Video Calls app (implementations/APP-PLUGINS.md). Additive only.
CREATE TABLE `meeting_links` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`event_id` text NOT NULL,
	`request_id` text NOT NULL,
	`provider` text NOT NULL,
	`provider_room_id` text,
	`join_url` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`error` text,
	`invites_held` integer DEFAULT false NOT NULL,
	`starts_at` integer NOT NULL,
	`ends_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `meeting_links_request_idx` ON `meeting_links` (`user_id`,`request_id`);
--> statement-breakpoint
CREATE INDEX `meeting_links_event_idx` ON `meeting_links` (`event_id`);
