DROP TABLE `pending_owner_keys`;
ALTER TABLE `owner` RENAME TO `owner_before_rollback`;
CREATE TABLE `owner` (
	`id` integer PRIMARY KEY NOT NULL,
	`password_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT "owner_is_one_row" CHECK("owner"."id" = 1)
);
INSERT INTO `owner` (`id`, `password_hash`, `created_at`)
SELECT `id`, '', `created_at` FROM `owner_before_rollback`;
DROP TABLE `owner_before_rollback`;
CREATE TABLE `throttles` (
	`kind` text PRIMARY KEY NOT NULL,
	`failures` integer NOT NULL,
	`locked_until` integer NOT NULL
);
DELETE FROM `d1_migrations` WHERE `name` = '0026_owner_key.sql';
