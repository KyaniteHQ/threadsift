CREATE TABLE `disagreement_pins` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`low_item_id` integer NOT NULL,
	`high_item_id` integer NOT NULL,
	`low_digest` integer NOT NULL,
	`high_digest` integer NOT NULL,
	`reason` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`low_item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`high_item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "disagreement_pins_order" CHECK("disagreement_pins"."low_item_id" < "disagreement_pins"."high_item_id"),
	CONSTRAINT "disagreement_pins_reason" CHECK("disagreement_pins"."reason" <> '')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `disagreement_pins_pair` ON `disagreement_pins` (`low_item_id`,`high_item_id`);--> statement-breakpoint
CREATE INDEX `disagreement_pins_high` ON `disagreement_pins` (`high_item_id`);--> statement-breakpoint
INSERT INTO `disagreement_pins` (`low_item_id`, `high_item_id`, `low_digest`, `high_digest`, `reason`, `created_at`)
SELECT
	min(`from_item_id`, `into_item_id`),
	max(`from_item_id`, `into_item_id`),
	CASE WHEN `from_item_id` < `into_item_id` THEN `from_digest` ELSE `into_digest` END,
	CASE WHEN `from_item_id` < `into_item_id` THEN `into_digest` ELSE `from_digest` END,
	`from_name`,
	`created_at`
FROM `pins`
WHERE `kind` = 'items-disagree'
ORDER BY `id`;--> statement-breakpoint
CREATE TABLE `__new_pins` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`from_key` text NOT NULL,
	`from_name` text NOT NULL,
	`into_tag_id` integer,
	`into_topic_id` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`into_tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`into_topic_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "pins_subject_check" CHECK(case "__new_pins"."kind" when 'tag-merge' then ("__new_pins"."into_tag_id" is not null and "__new_pins"."into_topic_id" is null) when 'topic-merge' then ("__new_pins"."into_tag_id" is null and "__new_pins"."into_topic_id" is not null) else 1 end),
	CONSTRAINT "pins_values_check" CHECK("__new_pins"."kind" in ('tag-merge', 'topic-merge'))
);
--> statement-breakpoint
INSERT INTO `__new_pins`("id", "kind", "from_key", "from_name", "into_tag_id", "into_topic_id", "created_at") SELECT "id", "kind", "from_key", "from_name", "into_tag_id", "into_topic_id", "created_at" FROM `pins` WHERE "kind" IN ('tag-merge', 'topic-merge');--> statement-breakpoint
UPDATE `sqlite_sequence` SET `seq` = max(`seq`, coalesce((SELECT `seq` FROM `sqlite_sequence` WHERE `name` = 'pins'), 0)) WHERE `name` = '__new_pins';--> statement-breakpoint
INSERT INTO `sqlite_sequence` (`name`, `seq`) SELECT '__new_pins', `seq` FROM `sqlite_sequence` WHERE `name` = 'pins' AND NOT EXISTS (SELECT 1 FROM `sqlite_sequence` WHERE `name` = '__new_pins');--> statement-breakpoint
DROP TABLE `pins`;--> statement-breakpoint
ALTER TABLE `__new_pins` RENAME TO `pins`;--> statement-breakpoint
CREATE UNIQUE INDEX `pins_kind_key` ON `pins` (`kind`,`from_key`);--> statement-breakpoint
CREATE INDEX `pins_into` ON `pins` (`into_tag_id`);--> statement-breakpoint
CREATE INDEX `pins_into_topic` ON `pins` (`into_topic_id`);--> statement-breakpoint
CREATE TRIGGER `library_changes_pins_insert` AFTER INSERT ON `pins` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'pins', json_array(NEW.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_pins_update` AFTER UPDATE ON `pins` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'pins', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'pins', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_pins_delete` AFTER DELETE ON `pins` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'pins', json_array(OLD.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_disagreement_pins_insert` AFTER INSERT ON `disagreement_pins` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'disagreement_pins', json_array(NEW.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_disagreement_pins_update` AFTER UPDATE ON `disagreement_pins` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'disagreement_pins', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'disagreement_pins', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_disagreement_pins_delete` AFTER DELETE ON `disagreement_pins` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'disagreement_pins', json_array(OLD.`id`);
END;
