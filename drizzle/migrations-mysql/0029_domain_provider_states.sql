CREATE TABLE `domain_provider_states` (
	`id` varchar(191) NOT NULL,
	`domain_id` varchar(191) NOT NULL,
	`value` longtext NOT NULL,
	`checked_at` bigint NOT NULL,
	CONSTRAINT `domain_provider_states_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `domain_provider_states` ADD CONSTRAINT `domain_provider_states_domain_id_domains_id_fk` FOREIGN KEY (`domain_id`) REFERENCES `domains`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `domain_provider_states_domain_idx` ON `domain_provider_states` (`domain_id`);