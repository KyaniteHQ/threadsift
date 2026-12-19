CREATE TABLE `__new_media` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_id` integer NOT NULL,
	`kind` text NOT NULL,
	`role` text DEFAULT 'photo' NOT NULL,
	`source_url` text NOT NULL,
	`final_url` text,
	`position` integer NOT NULL,
	`alt` text DEFAULT '' NOT NULL,
	`width` integer,
	`height` integer,
	`outcome` text NOT NULL,
	`reason` text,
	`file_key` text,
	`content_type` text,
	`size` integer,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "media_role_check" CHECK("__new_media"."role" in ('photo', 'author-picture')),
	CONSTRAINT "media_picture_is_image" CHECK("__new_media"."role" = 'photo' or "__new_media"."kind" = 'image'),
	CONSTRAINT "media_video_is_linked" CHECK(("__new_media"."kind" = 'video') = ("__new_media"."outcome" = 'linked')),
	CONSTRAINT "media_failed_has_reason" CHECK(("__new_media"."outcome" = 'failed') = ("__new_media"."reason" is not null)),
	CONSTRAINT "media_stored_has_file" CHECK(("__new_media"."outcome" = 'stored') = ("__new_media"."file_key" is not null and "__new_media"."content_type" is not null and "__new_media"."size" is not null))
);
--> statement-breakpoint
INSERT INTO `__new_media`("id", "item_id", "kind", "role", "source_url", "final_url", "position", "alt", "width", "height", "outcome", "reason", "file_key", "content_type", "size")
SELECT
	"id", "item_id", "kind",
	CASE WHEN "kind" = 'image' AND "source_url" GLOB 'https://pbs.twimg.com/profile_images/*' AND (SELECT `items`.`source` FROM `items` WHERE `items`.`id` = `media`.`item_id`) = 'x' THEN 'author-picture' ELSE 'photo' END,
	"source_url", "final_url", "position", "alt", "width", "height", "outcome", "reason", "file_key", "content_type", "size"
FROM `media`;--> statement-breakpoint
UPDATE `sqlite_sequence` SET `seq` = max(`seq`, coalesce((SELECT `seq` FROM `sqlite_sequence` WHERE `name` = 'media'), 0)) WHERE `name` = '__new_media';--> statement-breakpoint
INSERT INTO `sqlite_sequence` (`name`, `seq`) SELECT '__new_media', `seq` FROM `sqlite_sequence` WHERE `name` = 'media' AND NOT EXISTS (SELECT 1 FROM `sqlite_sequence` WHERE `name` = '__new_media');--> statement-breakpoint
DROP TABLE `media`;--> statement-breakpoint
ALTER TABLE `__new_media` RENAME TO `media`;--> statement-breakpoint
CREATE UNIQUE INDEX `media_item_source` ON `media` (`item_id`,`kind`,`source_url`);--> statement-breakpoint
CREATE UNIQUE INDEX `media_file_key` ON `media` (`file_key`);--> statement-breakpoint
CREATE TABLE `x_authors` (
	`item_id` integer NOT NULL,
	`handle` text NOT NULL,
	`display_name` text,
	`picture_media_id` integer,
	PRIMARY KEY(`item_id`, `handle`),
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`picture_media_id`) REFERENCES `media`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `x_authors_picture` ON `x_authors` (`picture_media_id`);--> statement-breakpoint
INSERT INTO `x_authors` (`item_id`, `handle`, `display_name`, `picture_media_id`)
SELECT
	`threads`.`item_id`, `author`.`key`, json_extract(`author`.`value`, '$.displayName'),
	(SELECT `media`.`id` FROM `media` WHERE `media`.`item_id` = `threads`.`item_id` AND `media`.`role` = 'author-picture' AND '/api/files/' || `media`.`file_key` = json_extract(`author`.`value`, '$.picture'))
FROM `threads`
JOIN json_each(`threads`.`x_attribution`) AS `author`
WHERE `threads`.`source` = 'x'
	AND `threads`.`generation` = (SELECT max(`newest`.`generation`) FROM `threads` AS `newest` WHERE `newest`.`item_id` = `threads`.`item_id`);--> statement-breakpoint
DELETE FROM `x_authors` WHERE `display_name` IS NULL AND `picture_media_id` IS NULL;--> statement-breakpoint
ALTER TABLE `threads` DROP COLUMN `x_attribution`;--> statement-breakpoint
CREATE TRIGGER `library_changes_media_insert` AFTER INSERT ON `media` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'media', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'files', json_array(NEW.`file_key`) WHERE NEW.`file_key` IS NOT NULL;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_media_update` AFTER UPDATE ON `media` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'media', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'media', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`) WHERE OLD.`item_id` IS NOT NEW.`item_id`;
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'files', json_array(NEW.`file_key`) WHERE NEW.`file_key` IS NOT NULL AND OLD.`file_key` IS NOT NEW.`file_key`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_media_delete` AFTER DELETE ON `media` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'media', json_array(OLD.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_x_authors_insert` AFTER INSERT ON `x_authors` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'x_authors', json_array(NEW.`item_id`, NEW.`handle`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_x_authors_update` AFTER UPDATE ON `x_authors` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'x_authors', json_array(NEW.`item_id`, NEW.`handle`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'x_authors', json_array(OLD.`item_id`, OLD.`handle`) WHERE (OLD.`item_id` IS NOT NEW.`item_id` OR OLD.`handle` IS NOT NEW.`handle`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_x_authors_delete` AFTER DELETE ON `x_authors` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'x_authors', json_array(OLD.`item_id`, OLD.`handle`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_media_insert` AFTER INSERT ON `media` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (NEW.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_media_update` AFTER UPDATE ON `media` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`, NEW.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_media_delete` AFTER DELETE ON `media` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`);
END;
