CREATE TABLE "backup_restore_state" (
	"id" text PRIMARY KEY NOT NULL,
	"status" text NOT NULL,
	"safety_backup_key" text
);
