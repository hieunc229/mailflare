CREATE TABLE `domain_deletions` (
	`domain_id` varchar(191) NOT NULL,
	`plan` longtext NOT NULL,
	`delete_after` bigint NOT NULL,
	`started_at` bigint,
	`error` longtext,
	`created_at` bigint NOT NULL,
	CONSTRAINT `domain_deletions_domain_id` PRIMARY KEY(`domain_id`)
);
--> statement-breakpoint
ALTER TABLE `domain_deletions` ADD CONSTRAINT `domain_deletions_domain_id_domains_id_fk` FOREIGN KEY (`domain_id`) REFERENCES `domains`(`id`) ON DELETE cascade ON UPDATE no action;