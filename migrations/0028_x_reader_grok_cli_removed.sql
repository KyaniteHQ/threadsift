UPDATE `x_settings` SET `reader` = 'auto' WHERE `reader` = 'grok-cli';--> statement-breakpoint
UPDATE `items` SET `x_note` = NULL WHERE `x_note` IN ('cli-not-installed', 'cli-signed-out', 'cli-not-proven', 'cli-unconfirmed', 'cli-usage-limit', 'cli-unreachable', 'cli-failed');--> statement-breakpoint
UPDATE `jobs` SET `wait_reason` = NULL WHERE `wait_reason` = 'x-reread';--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_x_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`reader` text NOT NULL,
	CONSTRAINT "x_settings_is_one_row" CHECK("__new_x_settings"."id" = 1),
	CONSTRAINT "x_settings_reader" CHECK("__new_x_settings"."reader" in ('auto', 'grok-bot', 'x-api'))
);
--> statement-breakpoint
INSERT INTO `__new_x_settings`("id", "reader") SELECT "id", "reader" FROM `x_settings`;--> statement-breakpoint
DROP TABLE `x_settings`;--> statement-breakpoint
ALTER TABLE `__new_x_settings` RENAME TO `x_settings`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
ALTER TABLE `x_verifications` DROP COLUMN `cli_attempts`;