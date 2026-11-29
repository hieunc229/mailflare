-- JMAP answers that only change when the account's state does (mailbox counts, Email/query totals and
-- pages), kept so any isolate can reuse them: a hit is one row read instead of a scan of the mailbox.
-- Derived data, never backed up. `cache_key` and `scope` are SHA-256 digests, `seq` is the change-log
-- sequence the answer belongs to, and rows of older sequences are deleted as newer ones are written.
-- Numbered past the migrations other open pull requests already claim (0103 to 0111 here, up to 0035 for
-- PostgreSQL and MySQL), so merging any of them first does not collide with this file.
CREATE TABLE `jmap_query_cache` (
	`cache_key` text PRIMARY KEY NOT NULL,
	`scope` text NOT NULL,
	`seq` integer NOT NULL,
	`value` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `jmap_query_cache_scope_seq_idx` ON `jmap_query_cache` (`scope`,`seq`);
