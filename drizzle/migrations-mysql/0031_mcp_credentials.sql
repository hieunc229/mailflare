CREATE TABLE `mcp_credentials` (
	`id` varchar(191) NOT NULL,
	`user_id` varchar(191) NOT NULL,
	`name` longtext NOT NULL,
	`url` longtext NOT NULL,
	`auth` varchar(64) NOT NULL DEFAULT 'bearer',
	`header_name` longtext,
	`secret` longtext,
	`encrypted` boolean NOT NULL DEFAULT false,
	`allowed_tools` longtext,
	`created_at` bigint NOT NULL,
	CONSTRAINT `mcp_credentials_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `mcp_credentials` ADD CONSTRAINT `mcp_credentials_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `mcp_credentials_user_idx` ON `mcp_credentials` (`user_id`);