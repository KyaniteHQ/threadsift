UPDATE `exports` SET `state` = 'failed', `failure` = 'replaced', `finished_at` = CAST(unixepoch('subsec') * 1000 AS integer), `updated_at` = CAST(unixepoch('subsec') * 1000 AS integer) WHERE `state` = 'running' OR (`state` = 'ready' AND (`copy_url` IS NULL OR `copy_state` = 'open'));
--> statement-breakpoint
DELETE FROM `library_changes`;
--> statement-breakpoint
UPDATE `jobs` SET `state` = 'done', `claim_expires` = NULL, `wait_reason` = NULL, `attempt_generation` = NULL, `attempt_supplied` = NULL, `stale_requeues` = 0 WHERE `state` <> 'done' AND `kind` = 'export' AND `export_id` IN (SELECT `id` FROM `exports` WHERE `state` = 'failed');
--> statement-breakpoint
CREATE TABLE `waiting_links` (
	`normalized_url` text PRIMARY KEY NOT NULL,
	`typed_url` text NOT NULL,
	`state` text NOT NULL,
	`day_started_at` integer,
	`last_tried_at` integer,
	`next_try_at` integer,
	`claim` text,
	`added_by_token` integer,
	CONSTRAINT "waiting_links_state_check" CHECK("waiting_links"."state" in ('unopened', 'unreached', 'no-host', 'not-found', 'refused') and ("waiting_links"."next_try_at" is null or "waiting_links"."state" in ('unopened', 'unreached')))
);
--> statement-breakpoint
CREATE INDEX `waiting_links_next_try` ON `waiting_links` (`next_try_at`);
--> statement-breakpoint
CREATE TRIGGER `library_changes_waiting_links_insert` AFTER INSERT ON `waiting_links` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'waiting_links', json_array(NEW.`normalized_url`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_waiting_links_update` AFTER UPDATE ON `waiting_links` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'waiting_links', json_array(NEW.`normalized_url`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'waiting_links', json_array(OLD.`normalized_url`) WHERE OLD.`normalized_url` IS NOT NEW.`normalized_url`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_waiting_links_delete` AFTER DELETE ON `waiting_links` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'waiting_links', json_array(OLD.`normalized_url`);
END;
