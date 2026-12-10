ALTER TABLE `app_settings` ADD `dav_contacts_enabled` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
UPDATE `app_settings` SET `dav_contacts_enabled` = `dav_enabled`;