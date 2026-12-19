CREATE TABLE `__new_digests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_id` integer NOT NULL,
	`digest` text NOT NULL,
	`title` text NOT NULL,
	`topic` text NOT NULL,
	`task_id` integer,
	`provider` text,
	`model` text,
	`generation` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`task_id`) REFERENCES `ai_tasks`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
INSERT INTO `__new_digests`(`id`, `item_id`, `digest`, `title`, `topic`, `task_id`, `provider`, `model`, `generation`, `created_at`)
SELECT
	`task_id`,
	`item_id`,
	`digest`,
	`title`,
	`topic`,
	CASE WHEN (SELECT `executor` FROM `ai_tasks` WHERE `ai_tasks`.`id` = `ranked`.`task_id`) = 'caller' THEN NULL ELSE `task_id` END,
	`provider`,
	`model`,
	`generation`,
	`created_at`
FROM (SELECT *, row_number() OVER (PARTITION BY `task_id` ORDER BY `item_id`) AS `copy` FROM `digests`) AS `ranked`
WHERE `task_id` > 0 AND `copy` = 1;--> statement-breakpoint
UPDATE `sqlite_sequence` SET `seq` = max(`seq`, coalesce((SELECT `seq` FROM `sqlite_sequence` WHERE `name` = 'ai_tasks'), 0)) WHERE `name` = '__new_digests';--> statement-breakpoint
INSERT INTO `sqlite_sequence` (`name`, `seq`) SELECT '__new_digests', `seq` FROM `sqlite_sequence` WHERE `name` = 'ai_tasks' AND NOT EXISTS (SELECT 1 FROM `sqlite_sequence` WHERE `name` = '__new_digests');--> statement-breakpoint
INSERT INTO `__new_digests`(`item_id`, `digest`, `title`, `topic`, `task_id`, `provider`, `model`, `generation`, `created_at`)
SELECT
	`item_id`,
	`digest`,
	`title`,
	`topic`,
	CASE WHEN (SELECT `executor` FROM `ai_tasks` WHERE `ai_tasks`.`id` = `ranked`.`task_id`) = 'caller' THEN NULL ELSE `task_id` END,
	`provider`,
	`model`,
	`generation`,
	`created_at`
FROM (SELECT *, row_number() OVER (PARTITION BY `task_id` ORDER BY `item_id`) AS `copy` FROM `digests`) AS `ranked`
WHERE NOT (`task_id` > 0 AND `copy` = 1)
ORDER BY `item_id`;--> statement-breakpoint
DROP TABLE `digests`;--> statement-breakpoint
ALTER TABLE `__new_digests` RENAME TO `digests`;--> statement-breakpoint
CREATE UNIQUE INDEX `digests_item` ON `digests` (`item_id`);--> statement-breakpoint
CREATE INDEX `digests_task` ON `digests` (`task_id`);--> statement-breakpoint
DELETE FROM `ai_tasks` WHERE `executor` = 'caller';--> statement-breakpoint
DROP INDEX `digests_task`;--> statement-breakpoint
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
