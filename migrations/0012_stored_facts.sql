INSERT INTO `guards` (`ok`) SELECT 2 FROM `restores` WHERE `state` IN ('uploading', 'running', 'paused', 'cancelling', 'cancel-failed') OR (`state` = 'failed' AND `wrote` = 1 AND `id` = (SELECT max(`id`) FROM `restores`));
--> statement-breakpoint
UPDATE `exports` SET `state` = 'failed', `failure` = 'replaced', `finished_at` = CAST(unixepoch('subsec') * 1000 AS integer), `updated_at` = CAST(unixepoch('subsec') * 1000 AS integer) WHERE `state` = 'running' OR (`state` = 'ready' AND (`copy_url` IS NULL OR `copy_state` = 'open'));
--> statement-breakpoint
DELETE FROM `library_changes`;
--> statement-breakpoint
UPDATE `jobs` SET `state` = 'done', `claim_expires` = NULL, `wait_reason` = NULL, `attempt_generation` = NULL, `attempt_supplied` = NULL, `stale_requeues` = 0 WHERE `state` <> 'done' AND `kind` = 'export' AND `export_id` IN (SELECT `id` FROM `exports` WHERE `state` = 'failed');
--> statement-breakpoint
ALTER TABLE `agent_tokens` ADD `added_day` integer;
--> statement-breakpoint
ALTER TABLE `agent_tokens` ADD `added_count` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `related_items` ADD `reason_outdated` integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE `waiting_links` ADD `leads_to` text;
--> statement-breakpoint
CREATE INDEX `ai_tasks_kind` ON `ai_tasks` (`kind`,`id`);
