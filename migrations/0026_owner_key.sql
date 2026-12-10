DROP TABLE `throttles`;--> statement-breakpoint
ALTER TABLE `owner` ADD `key_digest` text;--> statement-breakpoint
ALTER TABLE `owner` DROP COLUMN `password_hash`;
