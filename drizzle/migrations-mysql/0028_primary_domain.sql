CREATE TABLE `primary_domain` (
	`id` varchar(191) NOT NULL,
	`domain_id` varchar(191) NOT NULL,
	`updated_at` bigint NOT NULL,
	CONSTRAINT `primary_domain_id` PRIMARY KEY(`id`)
);--> statement-breakpoint
ALTER TABLE `primary_domain` ADD CONSTRAINT `primary_domain_domain_id_domains_id_fk` FOREIGN KEY (`domain_id`) REFERENCES `domains`(`id`) ON DELETE cascade ON UPDATE no action;