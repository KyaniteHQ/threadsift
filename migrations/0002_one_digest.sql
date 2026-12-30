INSERT INTO `guards` (`ok`) SELECT 2 FROM `restores` WHERE `state` IN ('uploading', 'running', 'paused', 'cancelling', 'cancel-failed') OR (`state` = 'failed' AND `wrote` = 1 AND `id` = (SELECT max(`id`) FROM `restores`));
--> statement-breakpoint
UPDATE `exports` SET `state` = 'failed', `failure` = 'replaced', `finished_at` = CAST(unixepoch('subsec') * 1000 AS integer), `updated_at` = CAST(unixepoch('subsec') * 1000 AS integer) WHERE `state` = 'running' OR (`state` = 'ready' AND (`copy_url` IS NULL OR `copy_state` = 'open'));
--> statement-breakpoint
DELETE FROM `library_changes`;
--> statement-breakpoint
UPDATE `jobs` SET `state` = 'done', `claim_expires` = NULL, `wait_reason` = NULL, `attempt_generation` = NULL, `attempt_supplied` = NULL, `stale_requeues` = 0 WHERE `state` <> 'done' AND ((`kind` IN ('digest', 'related_pick') AND `item_id` IN (SELECT `id` FROM `items` WHERE `source` = 'reddit')) OR (`kind` = 'export' AND `export_id` IN (SELECT `id` FROM `exports` WHERE `state` = 'failed')));
--> statement-breakpoint
UPDATE `jobs` SET `next_attempt_at` = CAST(unixepoch('subsec') * 1000 AS integer) WHERE `state` = 'queued' AND `wait_reason` = 'grok-bot';
--> statement-breakpoint
UPDATE `jobs` SET `wait_reason` = NULL, `next_attempt_at` = CAST(unixepoch('subsec') * 1000 AS integer) WHERE `wait_reason` = 'reddit-limit';
--> statement-breakpoint
CREATE TABLE `__new_jobs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`item_id` integer,
	`export_id` integer,
	`restore_id` integer,
	`address` text,
	`state` text NOT NULL,
	`attempts` integer NOT NULL,
	`stale_requeues` integer NOT NULL,
	`attempt_generation` integer,
	`next_attempt_at` integer NOT NULL,
	`claim_expires` integer,
	`wait_reason` text,
	`attempt_supplied` integer constraint jobs_attempt_supplied_check check (attempt_supplied is null or kind = 'digest'),
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`export_id`) REFERENCES `exports`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`restore_id`) REFERENCES `restores`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "jobs_values_check" CHECK("kind" in ('fetch', 'digest', 'x_verify', 'related_pick', 'export', 'restore') and "state" in ('queued', 'running', 'done')),
	CONSTRAINT "jobs_subject_check" CHECK(("item_id" is not null) = ("kind" in ('fetch', 'digest', 'x_verify', 'related_pick')) and ("export_id" is not null) = ("kind" = 'export') and ("restore_id" is not null) = ("kind" = 'restore')),
	CONSTRAINT "jobs_address_check" CHECK(("address" is not null) = ("kind" in ('fetch', 'x_verify')))
);
--> statement-breakpoint
INSERT INTO `sqlite_sequence` (`name`, `seq`) SELECT '__new_jobs', `seq` FROM `sqlite_sequence` WHERE `name` = 'jobs';
--> statement-breakpoint
INSERT INTO `__new_jobs` (`id`, `kind`, `item_id`, `export_id`, `restore_id`, `address`, `state`, `attempts`, `stale_requeues`, `attempt_generation`, `next_attempt_at`, `claim_expires`, `wait_reason`, `attempt_supplied`) SELECT `id`, `kind`, `item_id`, `export_id`, `restore_id`, `address`, `state`, `attempts`, `stale_requeues`, `attempt_generation`, `next_attempt_at`, `claim_expires`, `wait_reason`, `attempt_supplied` FROM `jobs` WHERE `kind` NOT IN ('topic_overview', 'proposals', 'topic_proposals', 'disagreement_proposals');
--> statement-breakpoint
DROP TABLE `jobs`;
--> statement-breakpoint
ALTER TABLE `__new_jobs` RENAME TO `jobs`;
--> statement-breakpoint
CREATE UNIQUE INDEX `jobs_one_open_per_item_kind` ON `jobs` (`item_id`,`kind`) WHERE "jobs"."state" <> 'done' and "jobs"."item_id" is not null;
--> statement-breakpoint
CREATE INDEX `jobs_by_item` ON `jobs` (`item_id`,`kind`);
--> statement-breakpoint
CREATE INDEX `jobs_state_next_attempt` ON `jobs` (`state`,`next_attempt_at`);
--> statement-breakpoint
CREATE TRIGGER `library_changes_jobs_insert` AFTER INSERT ON `jobs` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`) WHERE NEW.`item_id` IS NOT NULL;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_jobs_update` AFTER UPDATE OF `state` ON `jobs` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') AND (OLD.`state` = 'done') IS NOT (NEW.`state` = 'done') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`) WHERE NEW.`item_id` IS NOT NULL;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_jobs_delete` AFTER DELETE ON `jobs` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`) WHERE OLD.`item_id` IS NOT NULL;
END;
--> statement-breakpoint
CREATE TABLE `__new_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`model` text,
	`effort` text,
	`cli_choice` text,
	CONSTRAINT "settings_is_one_row" CHECK("id" = 1),
	CONSTRAINT "settings_provider_check" CHECK("provider" in ('claude-code', 'codex', 'grok-bot')),
	CONSTRAINT "settings_cli_columns" CHECK("provider" not in ('claude-code', 'codex') or ("cli_choice" is not null and "cli_choice" in ('recommended', 'cli-defaults', 'custom') and (("cli_choice" = 'custom' and ("model" is not null or "effort" is not null)) or ("cli_choice" <> 'custom' and "model" is null and "effort" is null)))),
	CONSTRAINT "settings_bot_columns" CHECK("provider" not in ('grok-bot') or ("model" is null and "effort" is null and "cli_choice" is null)),
	CONSTRAINT "settings_no_empty_text" CHECK(("model" is null or "model" <> '') and ("effort" is null or "effort" <> ''))
);
--> statement-breakpoint
INSERT INTO `__new_settings` (`id`, `provider`, `model`, `effort`, `cli_choice`) SELECT `id`, `provider`, `model`, `effort`, `cli_choice` FROM `settings` WHERE `provider` IN ('claude-code', 'codex', 'grok-bot');
--> statement-breakpoint
DROP TABLE `settings`;
--> statement-breakpoint
ALTER TABLE `__new_settings` RENAME TO `settings`;
--> statement-breakpoint
CREATE TRIGGER `settings_revision_delete` AFTER DELETE ON `settings` BEGIN
	UPDATE `ai_settings_revision` SET `revision` = `revision` + 1 WHERE `id` = 1;
END;
--> statement-breakpoint
CREATE TRIGGER `settings_revision_insert` AFTER INSERT ON `settings` BEGIN
	UPDATE `ai_settings_revision` SET `revision` = `revision` + 1 WHERE `id` = 1;
END;
--> statement-breakpoint
CREATE TRIGGER `settings_revision_update` AFTER UPDATE ON `settings` BEGIN
	UPDATE `ai_settings_revision` SET `revision` = `revision` + 1 WHERE `id` = 1;
END;
--> statement-breakpoint
ALTER TABLE `ai_settings_revision` ADD `language` text DEFAULT 'en' NOT NULL constraint ai_settings_language_check check (language glob '[a-z][a-z]');
--> statement-breakpoint
UPDATE `ai_settings_revision` SET `revision` = `revision` + 1 WHERE `id` = 1;
--> statement-breakpoint
DELETE FROM `ai_tasks` WHERE `kind` IN ('topic_overview', 'proposals', 'topic_proposals', 'disagreement_proposals');
--> statement-breakpoint
UPDATE `ai_tasks` SET `refusal` = CASE WHEN `state` = 'reported' THEN `refusal` ELSE 'stale' END, `state` = 'failed', `inputs` = '', `result` = NULL, `status` = NULL WHERE `state` IN ('running', 'reported');
--> statement-breakpoint
UPDATE `ai_tasks` SET `inputs` = '', `context` = NULL, `result` = NULL WHERE `item_id` IN (SELECT `id` FROM `items` WHERE `source` = 'reddit');
--> statement-breakpoint
UPDATE `ai_tasks` SET `result` = CASE WHEN json_valid(`result`) THEN json_remove(`result`, '$.summary', '$.digest.summary') ELSE NULL END WHERE `result` IS NOT NULL;
--> statement-breakpoint
UPDATE `x_verifications` SET `digest` = CASE WHEN json_valid(`digest`) THEN json_remove(`digest`, '$.summary') ELSE NULL END WHERE `digest` IS NOT NULL;
--> statement-breakpoint
DELETE FROM `scheduled_runs` WHERE `task` IN ('proposals', 'topic_proposals', 'highlight_proposals', 'overview_proposals', 'disagreement_proposals');
--> statement-breakpoint
DROP TABLE `tag_merge_proposals`;
--> statement-breakpoint
DROP TABLE `topic_merge_proposals`;
--> statement-breakpoint
DROP TABLE `highlight_lost_proposals`;
--> statement-breakpoint
DROP TABLE `overview_gap_proposals`;
--> statement-breakpoint
DROP TABLE `items_disagree_proposals`;
--> statement-breakpoint
DROP TABLE `merge_runs`;
--> statement-breakpoint
DROP TABLE `proposals`;
--> statement-breakpoint
DROP TABLE `pins`;
--> statement-breakpoint
DROP TABLE `disagreement_pins`;
--> statement-breakpoint
DROP TABLE `topic_pages`;
--> statement-breakpoint
DROP TABLE `topic_checks`;
--> statement-breakpoint
DROP TABLE `log_entries`;
--> statement-breakpoint
DROP TABLE `log_start`;
--> statement-breakpoint
DROP TABLE `vault_settings`;
--> statement-breakpoint
DROP TABLE `mirror_notes`;
--> statement-breakpoint
DROP TABLE `mirror_files`;
--> statement-breakpoint
DROP TABLE `reddit_account`;
--> statement-breakpoint
DROP TABLE `reddit_settings`;
--> statement-breakpoint
DROP TABLE `openrouter_connect_transactions`;
--> statement-breakpoint
DELETE FROM `sqlite_sequence` WHERE `name` NOT IN (SELECT `name` FROM `sqlite_master` WHERE `type` = 'table');
--> statement-breakpoint
UPDATE `highlights` SET `status` = 'gone', `start` = NULL, `prefix` = '', `suffix` = '', `hint` = 1 WHERE `item_id` IN (SELECT `id` FROM `items` WHERE `source` = 'reddit');
--> statement-breakpoint
DELETE FROM `search_parts` WHERE `kind` = 'summary' OR (`item_id` IN (SELECT `id` FROM `items` WHERE `source` = 'reddit') AND `kind` NOT IN ('title', 'tags', 'highlight', 'note'));
--> statement-breakpoint
DELETE FROM `thread_comments` WHERE `source` = 'reddit';
--> statement-breakpoint
DELETE FROM `digests` WHERE `item_id` IN (SELECT `id` FROM `items` WHERE `source` = 'reddit');
--> statement-breakpoint
DELETE FROM `supplied_digests` WHERE `item_id` IN (SELECT `id` FROM `items` WHERE `source` = 'reddit');
--> statement-breakpoint
DELETE FROM `pending_pages` WHERE `item_id` IN (SELECT `id` FROM `items` WHERE `source` = 'reddit');
--> statement-breakpoint
UPDATE `items` SET `post_text` = NULL, `post_text_key` = NULL, `digest_marker` = NULL, `generation` = `generation` + 1 WHERE `source` = 'reddit';
--> statement-breakpoint
CREATE TABLE `__new_threads` (
	`item_id` integer NOT NULL,
	`source` text NOT NULL,
	`generation` integer NOT NULL,
	`reported` integer,
	PRIMARY KEY(`item_id`, `generation`),
	FOREIGN KEY (`item_id`,`source`) REFERENCES `items`(`id`,`source`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "threads_source_check" CHECK("source" = 'x')
);
--> statement-breakpoint
INSERT INTO `__new_threads` (`item_id`, `source`, `generation`, `reported`) SELECT `item_id`, `source`, `generation`, `reported` FROM `threads` WHERE `source` = 'x';
--> statement-breakpoint
DROP TABLE `threads`;
--> statement-breakpoint
ALTER TABLE `__new_threads` RENAME TO `threads`;
--> statement-breakpoint
CREATE TRIGGER `library_changes_threads_insert` AFTER INSERT ON `threads` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'threads', json_array(NEW.`item_id`, NEW.`generation`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_threads_update` AFTER UPDATE ON `threads` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'threads', json_array(NEW.`item_id`, NEW.`generation`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'threads', json_array(OLD.`item_id`, OLD.`generation`) WHERE (OLD.`item_id` IS NOT NEW.`item_id` OR OLD.`generation` IS NOT NEW.`generation`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_threads_delete` AFTER DELETE ON `threads` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'threads', json_array(OLD.`item_id`, OLD.`generation`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_threads_insert` AFTER INSERT ON `threads` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_threads_update` AFTER UPDATE ON `threads` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`, NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_threads_delete` AFTER DELETE ON `threads` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`);
END;
--> statement-breakpoint
ALTER TABLE `digests` DROP COLUMN `summary`;
--> statement-breakpoint
ALTER TABLE `digests` ADD `from_comments` text DEFAULT '[]' NOT NULL constraint digests_from_comments_check check (case when json_valid(from_comments) then json_type(from_comments) = 'array' else 0 end);
--> statement-breakpoint
ALTER TABLE `supplied_digests` DROP COLUMN `summary`;
--> statement-breakpoint
UPDATE `items` SET `read_to_end` = 1 WHERE `reading_progress` IS NOT NULL AND `read_to_end` = 0;
--> statement-breakpoint
UPDATE `items` SET `reading_progress` = NULL WHERE `reading_progress` IS NOT NULL;
--> statement-breakpoint
DROP INDEX `items_resurfaced_on`;
--> statement-breakpoint
ALTER TABLE `items` DROP COLUMN `resurfaced_on`;
--> statement-breakpoint
ALTER TABLE `items` RENAME COLUMN `read_to_end` TO `opened`;
--> statement-breakpoint
ALTER TABLE `database_identity` DROP COLUMN `no_older_on`;
--> statement-breakpoint
INSERT INTO `search_words` (`search_words`) VALUES ('optimize');