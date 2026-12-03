CREATE TABLE "mcp_credentials" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"url" text NOT NULL,
	"auth" text DEFAULT 'bearer' NOT NULL,
	"header_name" text,
	"secret" text,
	"encrypted" boolean DEFAULT false NOT NULL,
	"allowed_tools" text,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mcp_credentials" ADD CONSTRAINT "mcp_credentials_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mcp_credentials_user_idx" ON "mcp_credentials" USING btree ("user_id");