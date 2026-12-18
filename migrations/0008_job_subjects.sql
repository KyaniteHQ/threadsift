CREATE TABLE `__new_jobs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`item_id` integer,
	`topic_id` integer,
	`export_id` integer,
	`restore_id` integer,
	`address` text,
	`state` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`stale_requeues` integer DEFAULT 0 NOT NULL,
	`attempt_generation` integer,
	`attempt_pending` text,
	`next_attempt_at` integer NOT NULL,
	`claim_expires` integer,
	`wait_reason` text,
	`single_call` text,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`topic_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`export_id`) REFERENCES `exports`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`restore_id`) REFERENCES `restores`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "jobs_values_check" CHECK("__new_jobs"."kind" in ('fetch', 'digest', 'x_verify', 'topic_overview', 'related_pick', 'proposals', 'topic_proposals', 'disagreement_proposals', 'export', 'restore') and "__new_jobs"."state" in ('queued', 'running', 'done')),
	CONSTRAINT "jobs_subject_check" CHECK(case case "__new_jobs"."kind" when 'fetch' then 'item' when 'digest' then 'item' when 'x_verify' then 'item' when 'related_pick' then 'item' when 'topic_overview' then 'topic' when 'proposals' then 'library' when 'topic_proposals' then 'library' when 'disagreement_proposals' then 'library' when 'export' then 'export' when 'restore' then 'restore' end when 'item' then ("__new_jobs"."item_id" is not null and "__new_jobs"."topic_id" is null and "__new_jobs"."export_id" is null and "__new_jobs"."restore_id" is null) when 'topic' then ("__new_jobs"."item_id" is null and "__new_jobs"."topic_id" is not null and "__new_jobs"."export_id" is null and "__new_jobs"."restore_id" is null) when 'library' then ("__new_jobs"."item_id" is null and "__new_jobs"."topic_id" is null and "__new_jobs"."export_id" is null and "__new_jobs"."restore_id" is null) when 'export' then ("__new_jobs"."item_id" is null and "__new_jobs"."topic_id" is null and "__new_jobs"."export_id" is not null and "__new_jobs"."restore_id" is null) when 'restore' then ("__new_jobs"."item_id" is null and "__new_jobs"."topic_id" is null and "__new_jobs"."export_id" is null and "__new_jobs"."restore_id" is not null) else 1 end),
	CONSTRAINT "jobs_address_check" CHECK(("__new_jobs"."address" is not null) = ("__new_jobs"."kind" in ('fetch', 'x_verify'))),
	CONSTRAINT "jobs_single_call_check" CHECK("__new_jobs"."single_call" is null or ("__new_jobs"."single_call" in ('unspent', 'spent') and "__new_jobs"."kind" = 'related_pick'))
);--> statement-breakpoint
UPDATE `ai_tasks` SET `state` = 'failed', `result` = NULL, `refusal` = 'stale', `status` = NULL
WHERE `state` = 'running' AND `job_id` IN (
	SELECT `id` FROM `jobs` WHERE `kind` = 'topic_overview' AND `topic_id` IS NULL
	UNION ALL
	SELECT `id` FROM (
		SELECT
			`id`,
			row_number() OVER (
				PARTITION BY `kind`, CASE `kind` WHEN 'topic_overview' THEN `topic_id` END
				ORDER BY `state` = 'running' DESC, CASE `kind` WHEN 'topic_overview' THEN `id` ELSE -`id` END
			) AS `place`
		FROM `jobs`
		WHERE `state` <> 'done'
			AND ((`kind` = 'topic_overview' AND `topic_id` IS NOT NULL) OR `kind` IN ('proposals', 'topic_proposals', 'disagreement_proposals'))
	)
	WHERE `place` > 1
);--> statement-breakpoint
UPDATE `ai_tasks` SET `item_id` = NULL
WHERE `job_id` IN (SELECT `id` FROM `jobs` WHERE `kind` IN ('topic_overview', 'proposals', 'topic_proposals', 'disagreement_proposals'));--> statement-breakpoint
UPDATE `jobs` SET `state` = 'done', `claim_expires` = NULL, `wait_reason` = NULL, `attempt_generation` = NULL, `attempt_pending` = NULL, `stale_requeues` = 0
WHERE `id` IN (
	SELECT `id` FROM (
		SELECT
			`id`,
			row_number() OVER (
				PARTITION BY `kind`, CASE `kind` WHEN 'topic_overview' THEN `topic_id` END
				ORDER BY `state` = 'running' DESC, CASE `kind` WHEN 'topic_overview' THEN `id` ELSE -`id` END
			) AS `place`
		FROM `jobs`
		WHERE `state` <> 'done'
			AND ((`kind` = 'topic_overview' AND `topic_id` IS NOT NULL) OR `kind` IN ('proposals', 'topic_proposals', 'disagreement_proposals'))
	)
	WHERE `place` > 1
);--> statement-breakpoint
INSERT INTO `__new_jobs`(`id`, `kind`, `item_id`, `topic_id`, `export_id`, `restore_id`, `address`, `state`, `attempts`, `stale_requeues`, `attempt_generation`, `attempt_pending`, `next_attempt_at`, `claim_expires`, `wait_reason`, `single_call`)
SELECT
	`id`,
	`kind`,
	CASE WHEN `kind` IN ('fetch', 'digest', 'x_verify', 'related_pick') THEN `item_id` END,
	CASE WHEN `kind` = 'topic_overview' THEN `topic_id` END,
	CASE WHEN `kind` = 'export' THEN (SELECT `id` FROM `exports` WHERE 'exports/' || `exports`.`id` = `jobs`.`address`) END,
	CASE WHEN `kind` = 'restore' THEN (SELECT `id` FROM `restores` WHERE 'restores/' || `restores`.`id` = `jobs`.`address`) END,
	CASE WHEN `kind` IN ('fetch', 'x_verify') THEN `address` END,
	`state`,
	`attempts`,
	`stale_requeues`,
	`attempt_generation`,
	`attempt_pending`,
	`next_attempt_at`,
	`claim_expires`,
	CASE WHEN `wait_reason` <> 'topic-busy' THEN `wait_reason` END,
	`single_call`
FROM `jobs`
WHERE CASE `kind`
	WHEN 'topic_overview' THEN `topic_id` IS NOT NULL
	WHEN 'export' THEN EXISTS (SELECT `id` FROM `exports` WHERE 'exports/' || `exports`.`id` = `jobs`.`address`)
	WHEN 'restore' THEN EXISTS (SELECT `id` FROM `restores` WHERE 'restores/' || `restores`.`id` = `jobs`.`address`)
	ELSE 1
END;--> statement-breakpoint
DELETE FROM `sqlite_sequence` WHERE `name` = '__new_jobs';--> statement-breakpoint
INSERT INTO `sqlite_sequence` (`name`, `seq`) SELECT '__new_jobs', `seq` FROM `sqlite_sequence` WHERE `name` = 'jobs';--> statement-breakpoint
DROP TABLE `jobs`;--> statement-breakpoint
ALTER TABLE `__new_jobs` RENAME TO `jobs`;--> statement-breakpoint
CREATE UNIQUE INDEX `jobs_one_open_per_item_kind` ON `jobs` (`item_id`,`kind`) WHERE "jobs"."state" <> 'done' and "jobs"."item_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `jobs_one_open_overview_per_topic` ON `jobs` (`topic_id`) WHERE "jobs"."state" <> 'done' and "jobs"."topic_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `jobs_one_open_library_run` ON `jobs` (`kind`) WHERE "jobs"."state" <> 'done' and "jobs"."kind" in ('proposals', 'topic_proposals', 'disagreement_proposals');--> statement-breakpoint
CREATE INDEX `jobs_by_item` ON `jobs` (`item_id`,`kind`);--> statement-breakpoint
CREATE INDEX `jobs_state_next_attempt` ON `jobs` (`state`,`next_attempt_at`);