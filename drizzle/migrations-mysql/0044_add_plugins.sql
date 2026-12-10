-- Plugin runtime state and generic plugin storage; see the SQLite twin 0120.
CREATE TABLE `plugin_states` (
	`plugin_id` varchar(191) NOT NULL,
	`enabled` boolean NOT NULL DEFAULT true,
	`installed_version` longtext,
	`choice` varchar(64),
	`choice_by` longtext,
	`choice_surface` longtext,
	`choice_at` bigint,
	`updated_at` bigint NOT NULL,
	CONSTRAINT `plugin_states_plugin_id` PRIMARY KEY(`plugin_id`)
);
--> statement-breakpoint
CREATE TABLE `plugin_records` (
	`id` varchar(191) NOT NULL,
	`plugin_id` varchar(191) NOT NULL,
	`collection` varchar(191) NOT NULL,
	`record_id` longtext NOT NULL,
	`data` longtext NOT NULL,
	`index_key` varchar(191),
	`sort_value` bigint,
	`updated_at` bigint NOT NULL,
	CONSTRAINT `plugin_records_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `plugin_records_key_idx` ON `plugin_records` (`plugin_id`,`collection`,`index_key`,`sort_value`);
--> statement-breakpoint
CREATE INDEX `plugin_records_sort_idx` ON `plugin_records` (`plugin_id`,`collection`,`sort_value`);
