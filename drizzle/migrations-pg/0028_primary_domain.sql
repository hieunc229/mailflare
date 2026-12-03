CREATE TABLE "primary_domain" (
	"id" text PRIMARY KEY NOT NULL,
	"domain_id" text NOT NULL,
	"updated_at" bigint NOT NULL
);--> statement-breakpoint
ALTER TABLE "primary_domain" ADD CONSTRAINT "primary_domain_domain_id_domains_id_fk" FOREIGN KEY ("domain_id") REFERENCES "public"."domains"("id") ON DELETE cascade ON UPDATE no action;