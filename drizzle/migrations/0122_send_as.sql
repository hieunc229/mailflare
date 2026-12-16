-- Send as: addresses outside this installation that a user may send from (Email app). Additive only.
ALTER TABLE `app_settings` ADD `send_as_enabled` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `domains` ADD `send_as` integer NOT NULL DEFAULT 0;
