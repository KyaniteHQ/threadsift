CREATE TABLE `__new_digests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_id` integer NOT NULL,
	`title` text NOT NULL,
	`summary` text NOT NULL,
	`key_points` text NOT NULL,
	`comments_read` integer,
	`task_id` integer,
	`provider` text,
	`model` text,
	`generation` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`task_id`) REFERENCES `ai_tasks`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "digests_key_points_check" CHECK(case when json_valid("__new_digests"."key_points") then json_type("__new_digests"."key_points") = 'array' else 0 end)
);
--> statement-breakpoint
INSERT INTO `__new_digests`(`id`, `item_id`, `title`, `summary`, `key_points`, `comments_read`, `task_id`, `provider`, `model`, `generation`, `created_at`)
SELECT
	`id`,
	`item_id`,
	`title`,
	trim(json_extract(`digest`, '$.summary'), char(9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279)),
	(SELECT json_group_array(trim(`value`, char(9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279)) ORDER BY `key`) FROM json_each(`digest`, '$.keyPoints')),
	CASE WHEN json_type(`digest`, '$.commentsRead') = 'integer' AND json_extract(`digest`, '$.commentsRead') >= 0 THEN json_extract(`digest`, '$.commentsRead') END,
	`task_id`,
	`provider`,
	`model`,
	`generation`,
	`created_at`
FROM `digests`
WHERE length(json_extract(replace(json_quote(trim(`title`, char(9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279))), '\u0000', '\ufffd'), '$')) BETWEEN 1 AND 240
AND CASE WHEN json_valid(`digest`) THEN
	json_type(`digest`, '$.summary') = 'text'
	AND (SELECT length(`text`) BETWEEN 1 AND 1200 AND length(`lines`) - length(replace(`lines`, char(10), '')) <= 1 FROM (SELECT `text`, replace(replace(`text`, char(13, 10), char(10)), char(13), char(10)) AS `lines` FROM (SELECT json_extract(replace(json_quote(trim(json_extract(`digest`, '$.summary'), char(9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279))), '\u0000', '\ufffd'), '$') AS `text`)))
	AND json_type(`digest`, '$.keyPoints') = 'array'
	AND json_array_length(`digest`, '$.keyPoints') BETWEEN 1 AND 12
	AND NOT EXISTS (SELECT 1 FROM json_each(`digest`, '$.keyPoints') WHERE `type` <> 'text' OR length(json_extract(replace(json_quote(trim(`value`, char(9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279))), '\u0000', '\ufffd'), '$')) NOT BETWEEN 1 AND 1200)
ELSE 0 END;--> statement-breakpoint
DELETE FROM `item_tags` WHERE `item_id` IN (SELECT `item_id` FROM `digests` WHERE `id` NOT IN (SELECT `id` FROM `__new_digests`));--> statement-breakpoint
DELETE FROM `search_parts` WHERE `kind` IN ('digest-title', 'summary', 'tags') AND `item_id` IN (SELECT `item_id` FROM `digests` WHERE `id` NOT IN (SELECT `id` FROM `__new_digests`));--> statement-breakpoint
UPDATE `ai_tasks` SET `context` = (
	SELECT json_object('source', json(max(`version`) FILTER (WHERE `place` = 0)), 'sent', json_group_array(json(`version`) ORDER BY `place`) FILTER (WHERE `place` > 0))
	FROM (
		SELECT `place`, json_object(
			'id', json_extract(`seen`, '$.id'),
			'digest', json_extract(`seen`, '$.digest'),
			'tagIds', CASE WHEN `unchanged` THEN '' || (SELECT json_group_array(`tag_id`) FROM (SELECT `tag_id` FROM `item_tags` WHERE `item_id` = json_extract(`seen`, '$.id') ORDER BY `tag_id`)) ELSE '' END,
			'topicId', CASE WHEN `unchanged` THEN (SELECT `topic_id` FROM `items` WHERE `id` = json_extract(`seen`, '$.id')) END
		) AS `version`
		FROM (
			SELECT `place`, `seen`, EXISTS (
				SELECT 1 FROM `digests`
				WHERE `digests`.`item_id` = json_extract(`seen`, '$.id')
				AND `digests`.`id` = json_extract(`seen`, '$.digest')
				AND `digests`.`id` IN (SELECT `id` FROM `__new_digests`)
				AND (CASE WHEN json_valid(`digests`.`digest`) THEN `digests`.`digest` -> '$.tags' END) IS json_extract(`seen`, '$.storedTags')
				AND `digests`.`topic` IS json_extract(`seen`, '$.storedTopic')
			) AS `unchanged`
			FROM (
				SELECT 0 AS `place`, json_extract(`ai_tasks`.`context`, '$.source') AS `seen`
				UNION ALL
				SELECT `key` + 1, `value` FROM json_each(`ai_tasks`.`context`, '$.sent')
			)
		)
	)
)
WHERE `kind` = 'related_pick' AND `executor` = 'grok-bot' AND `state` = 'running' AND json_type(CASE WHEN json_valid(`context`) THEN `context` END, '$.source.storedTopic') = 'text';--> statement-breakpoint
UPDATE `sqlite_sequence` SET `seq` = max(`seq`, coalesce((SELECT `seq` FROM `sqlite_sequence` WHERE `name` = 'digests'), 0)) WHERE `name` = '__new_digests';--> statement-breakpoint
INSERT INTO `sqlite_sequence` (`name`, `seq`) SELECT '__new_digests', `seq` FROM `sqlite_sequence` WHERE `name` = 'digests' AND NOT EXISTS (SELECT 1 FROM `sqlite_sequence` WHERE `name` = '__new_digests');--> statement-breakpoint
DROP TABLE `digests`;--> statement-breakpoint
ALTER TABLE `__new_digests` RENAME TO `digests`;--> statement-breakpoint
CREATE UNIQUE INDEX `digests_item` ON `digests` (`item_id`);--> statement-breakpoint
CREATE TRIGGER `library_changes_digests_insert` AFTER INSERT ON `digests` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digests', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'ai_tasks', json_array(NEW.`task_id`) WHERE NEW.`task_id` IS NOT NULL;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_digests_update` AFTER UPDATE ON `digests` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digests', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digests', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`) WHERE OLD.`item_id` IS NOT NEW.`item_id`;
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'ai_tasks', json_array(NEW.`task_id`) WHERE NEW.`task_id` IS NOT NULL;
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'ai_tasks', json_array(OLD.`task_id`) WHERE OLD.`task_id` IS NOT NULL AND OLD.`task_id` IS NOT NEW.`task_id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_digests_delete` AFTER DELETE ON `digests` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digests', json_array(OLD.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'ai_tasks', json_array(OLD.`task_id`) WHERE OLD.`task_id` IS NOT NULL;
END;
