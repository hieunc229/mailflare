-- JMAP answers kept per account state so any server process can reuse them; see the SQLite twin 0108.
CREATE TABLE `jmap_query_cache` (
	`cache_key` varchar(191) NOT NULL,
	`scope` varchar(191) NOT NULL,
	`seq` bigint NOT NULL,
	`value` longtext NOT NULL,
	`created_at` bigint NOT NULL,
	CONSTRAINT `jmap_query_cache_cache_key` PRIMARY KEY(`cache_key`)
);
--> statement-breakpoint
CREATE INDEX `jmap_query_cache_scope_seq_idx` ON `jmap_query_cache` (`scope`,`seq`);
