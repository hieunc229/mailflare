-- Video rooms made for calendar events by the Video Calls app; see the SQLite twin 0121.
CREATE TABLE "meeting_links" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"event_id" text NOT NULL,
	"request_id" text NOT NULL,
	"provider" text NOT NULL,
	"provider_room_id" text,
	"join_url" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"error" text,
	"invites_held" boolean DEFAULT false NOT NULL,
	"starts_at" bigint NOT NULL,
	"ends_at" bigint NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "meeting_links" ADD CONSTRAINT "meeting_links_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "meeting_links_request_idx" ON "meeting_links" USING btree ("user_id","request_id");
--> statement-breakpoint
CREATE INDEX "meeting_links_event_idx" ON "meeting_links" USING btree ("event_id");
