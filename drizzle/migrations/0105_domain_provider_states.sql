CREATE TABLE `domain_provider_states` (
	`id` text PRIMARY KEY NOT NULL,
	`domain_id` text NOT NULL,
	`value` text NOT NULL,
	`checked_at` integer NOT NULL,
	FOREIGN KEY (`domain_id`) REFERENCES `domains`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `domain_provider_states_domain_idx` ON `domain_provider_states` (`domain_id`);
