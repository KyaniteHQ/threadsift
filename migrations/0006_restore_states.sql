CREATE TABLE `__new_restores` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`state` text NOT NULL,
	`phase` text DEFAULT 'upload' NOT NULL,
	`cursor` text DEFAULT '{}' NOT NULL,
	`restored` text DEFAULT '{}' NOT NULL,
	`dropped` text DEFAULT '{}' NOT NULL,
	`wrote` integer DEFAULT false NOT NULL,
	`bytes` integer NOT NULL,
	`parts` integer NOT NULL,
	`part_bytes` integer NOT NULL,
	`failure` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`finished_at` integer,
	CONSTRAINT "restores_values_check" CHECK("__new_restores"."state" in ('uploading', 'running', 'paused', 'cancelling', 'cancel-failed', 'failed', 'done', 'cancelled')),
	CONSTRAINT "restores_wrote_check" CHECK("__new_restores"."wrote" in (0, 1)),
	CONSTRAINT "restores_failure_check" CHECK(("__new_restores"."failure" is not null) = ("__new_restores"."state" = 'failed')),
	CONSTRAINT "restores_finished_check" CHECK(("__new_restores"."finished_at" is not null) = ("__new_restores"."state" in ('done', 'cancelled'))),
	CONSTRAINT "restores_phase_check" CHECK("__new_restores"."state" = 'cancelled' or ("__new_restores"."phase" = 'undoing') = ("__new_restores"."state" in ('cancelling', 'cancel-failed')))
);
--> statement-breakpoint
INSERT INTO `__new_restores`(`id`, `state`, `phase`, `cursor`, `restored`, `dropped`, `wrote`, `bytes`, `parts`, `part_bytes`, `failure`, `created_at`, `updated_at`, `finished_at`)
SELECT
	`id`,
	CASE
		WHEN `state` = 'running' AND `phase` = 'undoing' THEN 'cancelling'
		WHEN `state` = 'failed' AND `phase` = 'undoing' THEN 'cancel-failed'
		WHEN `state` = 'failed' AND `failure` = 'gave-up' THEN 'paused'
		ELSE `state`
	END,
	`phase`,
	`cursor`,
	`restored`,
	`dropped`,
	`restored` <> '{}',
	`bytes`,
	`parts`,
	`part_bytes`,
	CASE
		WHEN `state` = 'failed' AND `phase` <> 'undoing' AND `failure` IS NOT 'gave-up' THEN coalesce(`failure`, 'format')
	END,
	`created_at`,
	`updated_at`,
	CASE WHEN `state` IN ('done', 'cancelled') THEN coalesce(`finished_at`, `updated_at`) END
FROM `restores`;--> statement-breakpoint
DELETE FROM `sqlite_sequence` WHERE `name` = '__new_restores';--> statement-breakpoint
INSERT INTO `sqlite_sequence` (`name`, `seq`) SELECT '__new_restores', `seq` FROM `sqlite_sequence` WHERE `name` = 'restores';--> statement-breakpoint
DROP TABLE `restores`;--> statement-breakpoint
ALTER TABLE `__new_restores` RENAME TO `restores`;--> statement-breakpoint
CREATE UNIQUE INDEX `restores_one_open` ON `restores` (1) WHERE "restores"."state" in ('uploading', 'running', 'paused', 'cancelling', 'cancel-failed');