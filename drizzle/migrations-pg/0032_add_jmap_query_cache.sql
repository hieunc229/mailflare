-- JMAP answers kept per account state so any server process can reuse them; see the SQLite twin 0108.
CREATE TABLE "jmap_query_cache" (
	"cache_key" text PRIMARY KEY NOT NULL,
	"scope" text NOT NULL,
	"seq" bigint NOT NULL,
	"value" text NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX "jmap_query_cache_scope_seq_idx" ON "jmap_query_cache" USING btree ("scope","seq");
