CREATE TABLE `primary_domain` (
	`id` text PRIMARY KEY NOT NULL,
	`domain_id` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`domain_id`) REFERENCES `domains`(`id`) ON UPDATE no action ON DELETE cascade
);
