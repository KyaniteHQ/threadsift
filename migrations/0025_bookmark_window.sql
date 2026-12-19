CREATE TABLE `bookmark_window` (
	`id` integer PRIMARY KEY NOT NULL,
	`pages` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "bookmark_window_is_one_row" CHECK("bookmark_window"."id" = 1),
	CONSTRAINT "bookmark_window_pages" CHECK(length("bookmark_window"."pages") between 1 and 62000
        and "bookmark_window"."pages" not glob '*[^0-9,;]*'
        and "bookmark_window"."pages" not glob '[,;]*'
        and "bookmark_window"."pages" not glob '*[,;]'
        and "bookmark_window"."pages" not glob '*[,;][,;]*'
        and length("bookmark_window"."pages") - length(replace("bookmark_window"."pages", ';', '')) < 20)
);
--> statement-breakpoint
WITH RECURSIVE `window_ids`(`id`, `rest`, `in_page`) AS (
	SELECT '', replace(`cursor`, ';', ',;,') || ',', 0 FROM `imports` WHERE `name` = 'x-bookmarks-marker' AND length(`cursor`) <= 62000
	UNION ALL
	SELECT
		substr(`rest`, 1, instr(`rest`, ',') - 1),
		substr(`rest`, instr(`rest`, ',') + 1),
		CASE WHEN substr(`rest`, 1, instr(`rest`, ',') - 1) = ';' THEN 0 ELSE `in_page` + 1 END
	FROM `window_ids` WHERE `rest` <> ''
)
INSERT OR IGNORE INTO `bookmark_window` (`id`, `pages`, `created_at`, `updated_at`)
SELECT 1, `cursor`, `created_at`, `updated_at` FROM `imports`
WHERE `name` = 'x-bookmarks-marker'
	AND NOT EXISTS (SELECT 1 FROM `window_ids` WHERE length(`id`) > 30 OR `in_page` > 100);--> statement-breakpoint
DELETE FROM `imports` WHERE `name` = 'x-bookmarks-marker';--> statement-breakpoint
CREATE TRIGGER `library_changes_bookmark_window_insert` AFTER INSERT ON `bookmark_window` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'bookmark_window', json_array(NEW.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_bookmark_window_update` AFTER UPDATE ON `bookmark_window` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'bookmark_window', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'bookmark_window', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_bookmark_window_delete` AFTER DELETE ON `bookmark_window` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'bookmark_window', json_array(OLD.`id`);
END;
