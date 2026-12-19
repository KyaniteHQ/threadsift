ALTER TABLE `vault_settings` ADD `lease_claim` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `vault_settings` DROP COLUMN `generation`;