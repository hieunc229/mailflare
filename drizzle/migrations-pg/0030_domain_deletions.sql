CREATE TABLE "domain_deletions" (
	"domain_id" text PRIMARY KEY NOT NULL,
	"plan" text NOT NULL,
	"delete_after" bigint NOT NULL,
	"started_at" bigint,
	"error" text,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "domain_deletions" ADD CONSTRAINT "domain_deletions_domain_id_domains_id_fk" FOREIGN KEY ("domain_id") REFERENCES "public"."domains"("id") ON DELETE cascade ON UPDATE no action;