CREATE TABLE `x_posts` (
	`item_id` integer NOT NULL,
	`id` text NOT NULL,
	`role` text NOT NULL,
	`position` integer NOT NULL,
	`author` text NOT NULL,
	`posted_at` integer,
	`start` integer,
	`length` integer,
	PRIMARY KEY(`item_id`, `id`),
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "x_posts_role_check" CHECK("x_posts"."role" in ('post', 'quoted', 'follow-up')),
	CONSTRAINT "x_posts_span" CHECK("x_posts"."start" >= 0 and "x_posts"."length" >= 0 and ("x_posts"."length" is null or "x_posts"."start" is not null))
);
--> statement-breakpoint
CREATE TABLE `digest_x_posts` (
	`item_id` integer NOT NULL,
	`id` text NOT NULL,
	PRIMARY KEY(`item_id`, `id`),
	FOREIGN KEY (`item_id`) REFERENCES `digests`(`item_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `x_posts` (`item_id`, `id`, `role`, `position`, `author`, `posted_at`, `start`, `length`)
SELECT `id`, substr(`normalized_url`, 24), 'post', 0, coalesce(`author`, ''), `posted_at`, 0, NULL
FROM `items`
WHERE `source` = 'x' AND `normalized_url` LIKE 'https://x.com/i/status/_%'
	AND (`post_text` IS NOT NULL OR `post_text_key` IS NOT NULL OR EXISTS (SELECT 1 FROM `threads` WHERE `threads`.`item_id` = `items`.`id`));--> statement-breakpoint
WITH `quote` AS (
	SELECT
		`threads`.`item_id` AS `item_id`,
		`author`.`key` AS `handle`,
		json_extract(`entry`.`value`, '$.id') AS `id`,
		json_extract(`entry`.`value`, '$.postedAt') AS `posted_at`,
		json_extract(`entry`.`value`, '$.line') AS `line`,
		row_number() OVER (PARTITION BY `threads`.`item_id` ORDER BY json_extract(`entry`.`value`, '$.line')) - 1 AS `depth`,
		`items`.`post_text` AS `text`,
		`threads`.`follow_ups` AS `follow_ups`
	FROM `threads`
	JOIN `items` ON `items`.`id` = `threads`.`item_id`
	JOIN json_each(`threads`.`x_attribution`) AS `author`
	JOIN json_each(`author`.`value`, '$.quotes') AS `entry`
	WHERE `threads`.`source` = 'x'
		AND `threads`.`generation` = (SELECT max(`newest`.`generation`) FROM `threads` AS `newest` WHERE `newest`.`item_id` = `threads`.`item_id`)
), `header` AS (
	SELECT *,
		substr('> > > > > > > > ', 1, 2 * (`depth` + 1)) AS `prefix`,
		'[@' || replace(`handle`, '_', '\_') || CASE WHEN `posted_at` IS NULL THEN '' ELSE ' · ' || strftime('%Y-%m-%d %H:%M', `posted_at` / 1000, 'unixepoch') || ' UTC' END || '](https://x.com/' AS `label`,
		char(10, 10) || 'Author follow-up posts that X did not confirm were not saved.' AS `note`
	FROM `quote`
), `seen` AS (
	SELECT *, instr(lower(`text`), lower(char(10) || `prefix` || `label` || `handle` || '/status/' || `id` || ')')) AS `found`
	FROM `header`
), `sited` AS (
	SELECT *, replace(substr(`text`, 1, `found`), char(13, 10), char(10)) AS `before`
	FROM `seen`
), `placed` AS (
	SELECT *,
		CASE WHEN `found` > 1 AND 1 + length(`before`) - length(replace(replace(replace(replace(`before`, char(13), ''), char(10), ''), char(8232), ''), char(8233), '')) = `line` THEN `found` ELSE 0 END AS `at`
	FROM `sited`
)
INSERT OR IGNORE INTO `x_posts` (`item_id`, `id`, `role`, `position`, `author`, `posted_at`, `start`, `length`)
SELECT
	`item_id`, `id`, 'quoted', `depth` + 1,
	CASE WHEN `at` > 0 THEN substr(`text`, `at` + 1 + length(`prefix`) + length(`label`), length(`handle`)) ELSE `handle` END,
	`posted_at`,
	CASE WHEN `at` > 0 THEN `at` END,
	CASE WHEN `at` > 0 AND `follow_ups` = 0 THEN length(`text`) - `at` - CASE WHEN substr(`text`, -length(`note`)) = `note` THEN length(`note`) ELSE 0 END END
FROM `placed`;--> statement-breakpoint
UPDATE `x_posts` SET `length` = (
	SELECT `quoted`.`start` - 2 FROM `x_posts` AS `quoted`
	WHERE `quoted`.`item_id` = `x_posts`.`item_id` AND `quoted`.`role` = 'quoted' AND `quoted`.`position` = 1
) WHERE `role` = 'post';--> statement-breakpoint
UPDATE `x_posts` SET `length` = (
	SELECT length(`text`) - length(`note`)
	FROM (SELECT `post_text` AS `text`, char(10, 10) || '> Quoted posts were not saved.' AS `note` FROM `items` WHERE `items`.`id` = `x_posts`.`item_id`)
	WHERE substr(`text`, -length(`note`)) = `note`
) WHERE `role` = 'post' AND `length` IS NULL;--> statement-breakpoint
INSERT OR IGNORE INTO `x_posts` (`item_id`, `id`, `role`, `position`, `author`, `posted_at`, `start`, `length`)
SELECT
	`threads`.`item_id`, `follow`.`value`, 'follow-up',
	1 + (SELECT count(*) FROM `x_posts` AS `quoted` WHERE `quoted`.`item_id` = `threads`.`item_id` AND `quoted`.`role` = 'quoted') + `follow`.`key`,
	coalesce(`items`.`author`, ''), NULL, NULL, NULL
FROM `threads`
JOIN `items` ON `items`.`id` = `threads`.`item_id`
JOIN json_each(`threads`.`follow_up_ids`) AS `follow`
WHERE `threads`.`source` = 'x'
	AND `threads`.`generation` = (SELECT max(`newest`.`generation`) FROM `threads` AS `newest` WHERE `newest`.`item_id` = `threads`.`item_id`);--> statement-breakpoint
INSERT OR IGNORE INTO `digest_x_posts` (`item_id`, `id`)
SELECT `held`.`item_id`, `held`.`id`
FROM (
	SELECT `threads`.`item_id` AS `item_id`, json_extract(`entry`.`value`, '$.id') AS `id`
	FROM `threads`
	JOIN json_each(`threads`.`x_attribution`) AS `author`
	JOIN json_each(`author`.`value`, '$.quotes') AS `entry`
	WHERE `threads`.`source` = 'x'
	UNION
	SELECT `threads`.`item_id`, `follow`.`value`
	FROM `threads`
	JOIN json_each(`threads`.`follow_up_ids`) AS `follow`
	WHERE `threads`.`source` = 'x'
) AS `held`
WHERE `held`.`id` IS NOT NULL
	AND EXISTS (SELECT 1 FROM `digests` WHERE `digests`.`item_id` = `held`.`item_id`)
	AND NOT EXISTS (SELECT 1 FROM `x_posts` WHERE `x_posts`.`item_id` = `held`.`item_id` AND `x_posts`.`id` = `held`.`id`);--> statement-breakpoint
UPDATE `threads` SET `x_attribution` = (
	SELECT CASE WHEN count(*) > 0 THEN json_group_object(`author`.`key`, json_remove(`author`.`value`, '$.quotes')) END
	FROM json_each(`threads`.`x_attribution`) AS `author`
	WHERE json_extract(`author`.`value`, '$.displayName') IS NOT NULL OR json_extract(`author`.`value`, '$.picture') IS NOT NULL
) WHERE `x_attribution` LIKE '%"quotes"%';--> statement-breakpoint
ALTER TABLE `threads` DROP COLUMN `follow_ups`;--> statement-breakpoint
ALTER TABLE `threads` DROP COLUMN `follow_up_ids`;--> statement-breakpoint
CREATE TRIGGER `library_changes_x_posts_insert` AFTER INSERT ON `x_posts` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'x_posts', json_array(NEW.`item_id`, NEW.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_x_posts_update` AFTER UPDATE ON `x_posts` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'x_posts', json_array(NEW.`item_id`, NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'x_posts', json_array(OLD.`item_id`, OLD.`id`) WHERE (OLD.`item_id` IS NOT NEW.`item_id` OR OLD.`id` IS NOT NEW.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_x_posts_delete` AFTER DELETE ON `x_posts` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'x_posts', json_array(OLD.`item_id`, OLD.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_digest_x_posts_insert` AFTER INSERT ON `digest_x_posts` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digest_x_posts', json_array(NEW.`item_id`, NEW.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_digest_x_posts_update` AFTER UPDATE ON `digest_x_posts` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digest_x_posts', json_array(NEW.`item_id`, NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digest_x_posts', json_array(OLD.`item_id`, OLD.`id`) WHERE (OLD.`item_id` IS NOT NEW.`item_id` OR OLD.`id` IS NOT NEW.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_digest_x_posts_delete` AFTER DELETE ON `digest_x_posts` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digest_x_posts', json_array(OLD.`item_id`, OLD.`id`);
END;
