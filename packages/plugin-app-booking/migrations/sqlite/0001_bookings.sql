CREATE TABLE `bookings` (
	`id` text PRIMARY KEY NOT NULL,
	`group_id` text NOT NULL,
	`event_id` text REFERENCES `booking_events`(`id`) ON DELETE set null,
	`event_name` text NOT NULL DEFAULT '',
	`host_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE cascade,
	`starts_at` integer NOT NULL,
	`ends_at` integer NOT NULL,
	`guest_name` text NOT NULL,
	`guest_email` text NOT NULL,
	`other_guests` text NOT NULL DEFAULT '[]',
	`notes` text NOT NULL DEFAULT '',
	`status` text NOT NULL DEFAULT 'confirmed',
	`created_at` integer NOT NULL
)
--> statement-breakpoint
CREATE INDEX `bookings_host_time_idx` ON `bookings` (`host_id`, `starts_at`)
--> statement-breakpoint
CREATE INDEX `bookings_group_idx` ON `bookings` (`group_id`)
