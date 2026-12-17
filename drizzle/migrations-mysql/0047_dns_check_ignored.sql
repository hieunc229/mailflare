-- Ignore check: see the SQLite twin 0123.
ALTER TABLE `domains` ADD `dns_check_ignored` boolean NOT NULL DEFAULT false;
