CREATE TABLE `domain_deletions` (
	`domain_id` text PRIMARY KEY NOT NULL,
	`plan` text NOT NULL,
	`delete_after` integer NOT NULL,
	`started_at` integer,
	`error` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`domain_id`) REFERENCES `domains`(`id`) ON UPDATE no action ON DELETE cascade
);
