CREATE TABLE `bookings` (
	`id` varchar(191) NOT NULL,
	`group_id` varchar(191) NOT NULL,
	`event_id` varchar(191),
	`event_name` longtext NOT NULL DEFAULT (''),
	`host_id` varchar(191) NOT NULL,
	`starts_at` bigint NOT NULL,
	`ends_at` bigint NOT NULL,
	`guest_name` longtext NOT NULL,
	`guest_email` longtext NOT NULL,
	`other_guests` longtext NOT NULL DEFAULT ('[]'),
	`notes` longtext NOT NULL DEFAULT (''),
	`status` varchar(191) NOT NULL DEFAULT 'confirmed',
	`created_at` bigint NOT NULL,
	CONSTRAINT `bookings_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `bookings` ADD CONSTRAINT `bookings_event_id_booking_events_id_fk` FOREIGN KEY (`event_id`) REFERENCES `booking_events`(`id`) ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `bookings` ADD CONSTRAINT `bookings_host_id_users_id_fk` FOREIGN KEY (`host_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX `bookings_host_time_idx` ON `bookings` (`host_id`,`starts_at`);
--> statement-breakpoint
CREATE INDEX `bookings_group_idx` ON `bookings` (`group_id`);
