-- Send as: see the SQLite twin 0122.
ALTER TABLE "app_settings" ADD COLUMN "send_as_enabled" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE "domains" ADD COLUMN "send_as" boolean NOT NULL DEFAULT false;
