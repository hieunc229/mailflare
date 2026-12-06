CREATE TABLE `backup_restore_state` (
	`id` varchar(191) NOT NULL,
	`status` varchar(64) NOT NULL,
	`safety_backup_key` longtext,
	CONSTRAINT `backup_restore_state_id` PRIMARY KEY(`id`)
);
