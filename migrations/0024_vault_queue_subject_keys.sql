CREATE TABLE `__old_mirror_notes` AS SELECT * FROM `mirror_notes`;--> statement-breakpoint
CREATE TABLE `__mirror_notes_sequence` AS SELECT `seq` FROM `sqlite_sequence` WHERE `name` = 'mirror_notes';--> statement-breakpoint
DROP TABLE `mirror_notes`;--> statement-breakpoint
CREATE TABLE `mirror_notes` (
	`sequence` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`subject_key` integer NOT NULL,
	`retry_at` integer DEFAULT 0 NOT NULL,
	`conflict_path` text,
	CONSTRAINT "mirror_notes_kind" CHECK("mirror_notes"."kind" in ('item', 'topic', 'index', 'log', 'log-month')),
	CONSTRAINT "mirror_notes_subject_key" CHECK(typeof("mirror_notes"."subject_key") = 'integer' and case "mirror_notes"."kind" when 'item' then "mirror_notes"."subject_key" > 0 when 'topic' then "mirror_notes"."subject_key" > 0 when 'index' then "mirror_notes"."subject_key" = 0 when 'log' then "mirror_notes"."subject_key" = 0 when 'log-month' then "mirror_notes"."subject_key" between 1 and 999912 and "mirror_notes"."subject_key" % 100 between 1 and 12 end),
	CONSTRAINT "mirror_notes_retry" CHECK("mirror_notes"."retry_at" >= 0)
);--> statement-breakpoint
CREATE UNIQUE INDEX `mirror_notes_subject` ON `mirror_notes` (`kind`,`subject_key`);--> statement-breakpoint
INSERT INTO `mirror_notes` (`sequence`, `kind`, `subject_key`, `retry_at`, `conflict_path`)
SELECT `sequence`, `kind`, `subject_id`, `retry_at`, `conflict_path`
FROM `__old_mirror_notes`
WHERE typeof(`subject_id`) = 'integer' AND CASE `kind`
	WHEN 'item' THEN `subject_id` > 0
	WHEN 'topic' THEN `subject_id` > 0
	WHEN 'index' THEN `subject_id` = 0
	WHEN 'log' THEN `subject_id` = 0
	WHEN 'log-month' THEN `subject_id` BETWEEN 1 AND 999912 AND `subject_id` % 100 BETWEEN 1 AND 12
END
ORDER BY `sequence`;--> statement-breakpoint
UPDATE `sqlite_sequence` SET `seq` = max(`seq`, (SELECT coalesce(max(`seq`), 0) FROM `__mirror_notes_sequence`)) WHERE `name` = 'mirror_notes';--> statement-breakpoint
INSERT INTO `sqlite_sequence` (`name`, `seq`)
SELECT 'mirror_notes', `seq` FROM `__mirror_notes_sequence`
WHERE NOT EXISTS (SELECT 1 FROM `sqlite_sequence` WHERE `name` = 'mirror_notes');--> statement-breakpoint
DROP TABLE `__old_mirror_notes`;--> statement-breakpoint
DROP TABLE `__mirror_notes_sequence`;--> statement-breakpoint
CREATE TABLE `__old_mirror_files` AS SELECT * FROM `mirror_files`;--> statement-breakpoint
DROP TABLE `mirror_files`;--> statement-breakpoint
CREATE TABLE `mirror_files` (
	`path` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`subject_key` integer NOT NULL,
	`sequence` integer NOT NULL,
	`sha` text,
	CONSTRAINT "mirror_files_kind" CHECK("mirror_files"."kind" in ('item', 'topic', 'index', 'log', 'log-month')),
	CONSTRAINT "mirror_files_subject_key" CHECK(typeof("mirror_files"."subject_key") = 'integer' and case "mirror_files"."kind" when 'item' then "mirror_files"."subject_key" > 0 when 'topic' then "mirror_files"."subject_key" > 0 when 'index' then "mirror_files"."subject_key" = 0 when 'log' then "mirror_files"."subject_key" = 0 when 'log-month' then "mirror_files"."subject_key" between 1 and 999912 and "mirror_files"."subject_key" % 100 between 1 and 12 end)
);--> statement-breakpoint
INSERT INTO `mirror_files` (`path`, `kind`, `subject_key`, `sequence`, `sha`)
SELECT `path`, `kind`, `subject_id`, `sequence`, `sha`
FROM `__old_mirror_files`
WHERE typeof(`subject_id`) = 'integer' AND CASE `kind`
	WHEN 'item' THEN `subject_id` > 0
	WHEN 'topic' THEN `subject_id` > 0
	WHEN 'index' THEN `subject_id` = 0
	WHEN 'log' THEN `subject_id` = 0
	WHEN 'log-month' THEN `subject_id` BETWEEN 1 AND 999912 AND `subject_id` % 100 BETWEEN 1 AND 12
END
ORDER BY `path`;--> statement-breakpoint
DROP TABLE `__old_mirror_files`;
