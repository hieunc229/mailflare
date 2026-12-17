-- Ignore check: hides the inbox reminder for a domain whose DNS is incomplete. Additive only.
ALTER TABLE `domains` ADD `dns_check_ignored` integer NOT NULL DEFAULT 0;
