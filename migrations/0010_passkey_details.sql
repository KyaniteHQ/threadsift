INSERT INTO `guards` (`ok`) SELECT 2 FROM `restores` WHERE `state` IN ('uploading', 'running', 'paused', 'cancelling', 'cancel-failed') OR (`state` = 'failed' AND `wrote` = 1 AND `id` = (SELECT max(`id`) FROM `restores`));
--> statement-breakpoint
UPDATE `exports` SET `state` = 'failed', `failure` = 'replaced', `finished_at` = CAST(unixepoch('subsec') * 1000 AS integer), `updated_at` = CAST(unixepoch('subsec') * 1000 AS integer) WHERE `state` = 'running' OR (`state` = 'ready' AND (`copy_url` IS NULL OR `copy_state` = 'open'));
--> statement-breakpoint
DELETE FROM `library_changes`;
--> statement-breakpoint
UPDATE `jobs` SET `state` = 'done', `claim_expires` = NULL, `wait_reason` = NULL, `attempt_generation` = NULL, `attempt_supplied` = NULL, `stale_requeues` = 0 WHERE `state` <> 'done' AND `kind` = 'export' AND `export_id` IN (SELECT `id` FROM `exports` WHERE `state` = 'failed');
--> statement-breakpoint
ALTER TABLE `passkeys` ADD `aaguid` text;
--> statement-breakpoint
ALTER TABLE `passkeys` ADD `transports` text;
--> statement-breakpoint
ALTER TABLE `passkeys` ADD `device_type` text;
--> statement-breakpoint
ALTER TABLE `passkeys` ADD `backed_up` integer;
--> statement-breakpoint
ALTER TABLE `passkeys` ADD `last_used_at` integer;