PRAGMA defer_foreign_keys = on;--> statement-breakpoint
CREATE TABLE `declined_tag_pairs` (
	`low_id` integer NOT NULL,
	`high_id` integer NOT NULL,
	PRIMARY KEY(`low_id`, `high_id`),
	FOREIGN KEY (`low_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`high_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "declined_tag_pairs_order" CHECK("declined_tag_pairs"."low_id" < "declined_tag_pairs"."high_id")
);--> statement-breakpoint
CREATE INDEX `declined_tag_pairs_high` ON `declined_tag_pairs` (`high_id`);--> statement-breakpoint
CREATE TABLE `declined_topic_pairs` (
	`low_id` integer NOT NULL,
	`high_id` integer NOT NULL,
	PRIMARY KEY(`low_id`, `high_id`),
	FOREIGN KEY (`low_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`high_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "declined_topic_pairs_order" CHECK("declined_topic_pairs"."low_id" < "declined_topic_pairs"."high_id")
);--> statement-breakpoint
CREATE INDEX `declined_topic_pairs_high` ON `declined_topic_pairs` (`high_id`);--> statement-breakpoint
INSERT INTO `declined_tag_pairs` (`low_id`, `high_id`)
SELECT min(`from_tag_id`, `into_tag_id`), max(`from_tag_id`, `into_tag_id`)
FROM `tag_merge_proposals`
WHERE `proposal_id` IN (SELECT `id` FROM `proposals` WHERE `state` = 'declined');--> statement-breakpoint
INSERT INTO `declined_topic_pairs` (`low_id`, `high_id`)
SELECT min(`from_topic_id`, `into_topic_id`), max(`from_topic_id`, `into_topic_id`)
FROM `topic_merge_proposals`
WHERE `proposal_id` IN (SELECT `id` FROM `proposals` WHERE `state` = 'declined');--> statement-breakpoint
DELETE FROM `tag_merge_proposals` WHERE `proposal_id` IN (SELECT `id` FROM `proposals` WHERE `state` = 'declined');--> statement-breakpoint
DELETE FROM `topic_merge_proposals` WHERE `proposal_id` IN (SELECT `id` FROM `proposals` WHERE `state` = 'declined');--> statement-breakpoint
DELETE FROM `proposals` WHERE `id` NOT IN (
	SELECT `proposal_id` FROM `tag_merge_proposals`
	UNION ALL SELECT `proposal_id` FROM `topic_merge_proposals`
	UNION ALL SELECT `proposal_id` FROM `highlight_lost_proposals`
	UNION ALL SELECT `proposal_id` FROM `overview_gap_proposals`
	UNION ALL SELECT `proposal_id` FROM `items_disagree_proposals`
);--> statement-breakpoint
DROP TRIGGER `highlight_lost_proposals_gone`;--> statement-breakpoint
DROP TRIGGER `items_disagree_proposals_gone`;--> statement-breakpoint
DROP TRIGGER `overview_gap_proposals_gone`;--> statement-breakpoint
DROP TRIGGER `tag_merge_proposals_gone`;--> statement-breakpoint
DROP TRIGGER `topic_merge_proposals_gone`;--> statement-breakpoint
CREATE TABLE `__old_proposals` AS SELECT * FROM `proposals`;--> statement-breakpoint
CREATE TABLE `__proposal_sequence` AS SELECT `seq` FROM `sqlite_sequence` WHERE `name` = 'proposals';--> statement-breakpoint
DROP TABLE `proposals`;--> statement-breakpoint
CREATE TABLE `proposals` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`reason` text,
	`state` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT "proposals_values_check" CHECK("proposals"."kind" in ('tag-merge', 'topic-merge', 'highlight-lost', 'overview-gap', 'items-disagree') and "proposals"."state" in ('open', 'rejected', 'accepted')),
	CONSTRAINT "proposals_reason" CHECK(case when "proposals"."kind" in ('tag-merge', 'topic-merge') or ("proposals"."kind" = 'items-disagree' and "proposals"."state" <> 'accepted') then length(coalesce("proposals"."reason", '')) > 0 else "proposals"."reason" is null end)
);--> statement-breakpoint
CREATE UNIQUE INDEX `proposals_id_kind` ON `proposals` (`id`,`kind`);--> statement-breakpoint
CREATE INDEX `proposals_state` ON `proposals` (`state`,`id`);--> statement-breakpoint
INSERT INTO `proposals` (`id`, `kind`, `reason`, `state`, `created_at`)
SELECT
	`id`,
	`kind`,
	CASE WHEN `kind` IN ('highlight-lost', 'overview-gap') THEN NULL ELSE `reason` END,
	CASE `state` WHEN 'accepting' THEN 'accepted' ELSE `state` END,
	`created_at`
FROM `__old_proposals`
ORDER BY `id`;--> statement-breakpoint
UPDATE `sqlite_sequence` SET `seq` = max(`seq`, (SELECT coalesce(max(`seq`), 0) FROM `__proposal_sequence`)) WHERE `name` = 'proposals';--> statement-breakpoint
INSERT INTO `sqlite_sequence` (`name`, `seq`)
SELECT 'proposals', `seq` FROM `__proposal_sequence`
WHERE NOT EXISTS (SELECT 1 FROM `sqlite_sequence` WHERE `name` = 'proposals');--> statement-breakpoint
CREATE TABLE `merge_runs` (
	`proposal_id` integer PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`cursor` integer,
	`moved` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`failed_runs` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`proposal_id`,`kind`) REFERENCES `proposals`(`id`,`kind`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "merge_runs_kind" CHECK("merge_runs"."kind" in ('tag-merge', 'topic-merge'))
);--> statement-breakpoint
INSERT INTO `merge_runs` (`proposal_id`, `kind`, `cursor`, `moved`, `revision`, `failed_runs`)
SELECT `id`, `kind`, `cursor`, coalesce(`moved`, 0), coalesce(`unit_revision`, 0), coalesce(`failed_runs`, 0)
FROM `__old_proposals`
WHERE `state` = 'accepting'
ORDER BY `id`;--> statement-breakpoint
DROP TABLE `__old_proposals`;--> statement-breakpoint
DROP TABLE `__proposal_sequence`;--> statement-breakpoint
CREATE TRIGGER `highlight_lost_proposals_gone` AFTER DELETE ON `highlight_lost_proposals` BEGIN
	DELETE FROM `proposals` WHERE `id` = OLD.`proposal_id` AND `state` <> 'accepted';
END;--> statement-breakpoint
CREATE TRIGGER `items_disagree_proposals_gone` AFTER DELETE ON `items_disagree_proposals` BEGIN
	DELETE FROM `proposals` WHERE `id` = OLD.`proposal_id` AND `state` <> 'accepted';
END;--> statement-breakpoint
CREATE TRIGGER `overview_gap_proposals_gone` AFTER DELETE ON `overview_gap_proposals` BEGIN
	DELETE FROM `proposals` WHERE `id` = OLD.`proposal_id` AND `state` <> 'accepted';
END;--> statement-breakpoint
CREATE TRIGGER `tag_merge_proposals_gone` AFTER DELETE ON `tag_merge_proposals` BEGIN
	DELETE FROM `proposals` WHERE `id` = OLD.`proposal_id` AND `state` <> 'accepted';
END;--> statement-breakpoint
CREATE TRIGGER `topic_merge_proposals_gone` AFTER DELETE ON `topic_merge_proposals` BEGIN
	DELETE FROM `proposals` WHERE `id` = OLD.`proposal_id` AND `state` <> 'accepted';
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_proposals_insert` AFTER INSERT ON `proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'proposals', json_array(NEW.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_proposals_update` AFTER UPDATE ON `proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'proposals', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'proposals', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_proposals_delete` AFTER DELETE ON `proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'proposals', json_array(OLD.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_declined_tag_pairs_insert` AFTER INSERT ON `declined_tag_pairs` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'declined_tag_pairs', json_array(NEW.`low_id`, NEW.`high_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_declined_tag_pairs_update` AFTER UPDATE ON `declined_tag_pairs` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'declined_tag_pairs', json_array(NEW.`low_id`, NEW.`high_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'declined_tag_pairs', json_array(OLD.`low_id`, OLD.`high_id`) WHERE (OLD.`low_id` IS NOT NEW.`low_id` OR OLD.`high_id` IS NOT NEW.`high_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_declined_tag_pairs_delete` AFTER DELETE ON `declined_tag_pairs` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'declined_tag_pairs', json_array(OLD.`low_id`, OLD.`high_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_declined_topic_pairs_insert` AFTER INSERT ON `declined_topic_pairs` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'declined_topic_pairs', json_array(NEW.`low_id`, NEW.`high_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_declined_topic_pairs_update` AFTER UPDATE ON `declined_topic_pairs` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'declined_topic_pairs', json_array(NEW.`low_id`, NEW.`high_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'declined_topic_pairs', json_array(OLD.`low_id`, OLD.`high_id`) WHERE (OLD.`low_id` IS NOT NEW.`low_id` OR OLD.`high_id` IS NOT NEW.`high_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_declined_topic_pairs_delete` AFTER DELETE ON `declined_topic_pairs` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'declined_topic_pairs', json_array(OLD.`low_id`, OLD.`high_id`);
END;
