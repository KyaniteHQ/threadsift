ALTER TABLE `x_verifications` ADD `cli_attempts` integer;
CREATE TABLE `__new_x_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`reader` text NOT NULL,
	CONSTRAINT "x_settings_is_one_row" CHECK("__new_x_settings"."id" = 1),
	CONSTRAINT "x_settings_reader" CHECK("__new_x_settings"."reader" in ('auto', 'grok-bot', 'grok-cli', 'x-api'))
);
INSERT INTO `__new_x_settings` (`id`, `reader`) SELECT `id`, `reader` FROM `x_settings`;
DROP TABLE `x_settings`;
ALTER TABLE `__new_x_settings` RENAME TO `x_settings`;
DELETE FROM `d1_migrations` WHERE `name` = '0028_x_reader_grok_cli_removed.sql';
