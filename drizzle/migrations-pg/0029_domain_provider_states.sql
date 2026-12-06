CREATE TABLE "domain_provider_states" (
	"id" text PRIMARY KEY NOT NULL,
	"domain_id" text NOT NULL,
	"value" text NOT NULL,
	"checked_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "domain_provider_states" ADD CONSTRAINT "domain_provider_states_domain_id_domains_id_fk" FOREIGN KEY ("domain_id") REFERENCES "public"."domains"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "domain_provider_states_domain_idx" ON "domain_provider_states" USING btree ("domain_id");