INSERT INTO `guards` (`ok`) SELECT 2 FROM `restores` WHERE `state` IN ('uploading', 'running', 'paused', 'cancelling', 'cancel-failed') OR (`state` = 'failed' AND `wrote` = 1 AND `id` = (SELECT max(`id`) FROM `restores`));
--> statement-breakpoint
UPDATE `exports` SET `state` = 'failed', `failure` = 'replaced', `finished_at` = CAST(unixepoch('subsec') * 1000 AS integer), `updated_at` = CAST(unixepoch('subsec') * 1000 AS integer) WHERE `state` = 'running' OR (`state` = 'ready' AND (`copy_url` IS NULL OR `copy_state` = 'open'));
--> statement-breakpoint
DELETE FROM `library_changes`;
--> statement-breakpoint
UPDATE `jobs` SET `state` = 'done', `claim_expires` = NULL, `wait_reason` = NULL, `attempt_generation` = NULL, `attempt_supplied` = NULL, `stale_requeues` = 0 WHERE `state` <> 'done' AND `kind` = 'export' AND `export_id` IN (SELECT `id` FROM `exports` WHERE `state` = 'failed');
--> statement-breakpoint
ALTER TABLE `tidyings` ADD `caller` text;
--> statement-breakpoint
ALTER TABLE `tidied_items` ADD `title` text;
--> statement-breakpoint
UPDATE `agent_tokens` SET `scopes` = (SELECT json_group_array(CASE `value` WHEN 'digest' THEN 'change' ELSE `value` END ORDER BY `key`) FROM json_each(`agent_tokens`.`scopes`) WHERE `value` <> 'digest' OR EXISTS (SELECT 1 FROM json_each(`agent_tokens`.`scopes`) WHERE `value` = 'add')) WHERE json_type(iif(json_valid(`scopes`), `scopes`, 'null')) = 'array' AND NOT EXISTS (SELECT 1 FROM json_each(iif(json_valid(`agent_tokens`.`scopes`), `agent_tokens`.`scopes`, '[]')) WHERE `value` IS NOT 'read' AND `value` IS NOT 'add' AND `value` IS NOT 'digest' AND `value` IS NOT 'delete');
