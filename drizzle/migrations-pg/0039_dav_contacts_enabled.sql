ALTER TABLE "app_settings" ADD COLUMN "dav_contacts_enabled" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
UPDATE "app_settings" SET "dav_contacts_enabled" = "dav_enabled";