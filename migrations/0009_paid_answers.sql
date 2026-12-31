INSERT INTO `guards` (`ok`) SELECT 2 FROM `restores` WHERE `state` IN ('uploading', 'running', 'paused', 'cancelling', 'cancel-failed') OR (`state` = 'failed' AND `wrote` = 1 AND `id` = (SELECT max(`id`) FROM `restores`));
--> statement-breakpoint
UPDATE `exports` SET `state` = 'failed', `failure` = 'replaced', `finished_at` = CAST(unixepoch('subsec') * 1000 AS integer), `updated_at` = CAST(unixepoch('subsec') * 1000 AS integer) WHERE `state` = 'running' OR (`state` = 'ready' AND (`copy_url` IS NULL OR `copy_state` = 'open'));
--> statement-breakpoint
DELETE FROM `library_changes`;
--> statement-breakpoint
UPDATE `jobs` SET `state` = 'done', `claim_expires` = NULL, `wait_reason` = NULL, `attempt_generation` = NULL, `attempt_supplied` = NULL, `stale_requeues` = 0 WHERE `state` <> 'done' AND `kind` = 'export' AND `export_id` IN (SELECT `id` FROM `exports` WHERE `state` = 'failed');
--> statement-breakpoint
CREATE TABLE `x_api_answers` (
	`job_id` integer NOT NULL,
	`position` integer NOT NULL,
	`request` text NOT NULL,
	`answer` text,
	PRIMARY KEY(`job_id`, `position`),
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `jobs` ADD `claims` integer DEFAULT 2 NOT NULL;
--> statement-breakpoint
UPDATE `x_checks` SET `reserved_micros` = 0 WHERE `state` IN ('done', 'failed');
--> statement-breakpoint
CREATE TRIGGER `x_api_answers_of_a_closed_job` AFTER UPDATE OF `state` ON `jobs` WHEN NEW.`state` = 'done' BEGIN
	DELETE FROM `x_api_answers` WHERE `job_id` = NEW.`id`;
END;
