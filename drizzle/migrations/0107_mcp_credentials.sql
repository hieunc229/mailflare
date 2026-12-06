CREATE TABLE `mcp_credentials` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`auth` text DEFAULT 'bearer' NOT NULL,
	`header_name` text,
	`secret` text,
	`encrypted` integer DEFAULT false NOT NULL,
	`allowed_tools` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `mcp_credentials_user_idx` ON `mcp_credentials` (`user_id`);
