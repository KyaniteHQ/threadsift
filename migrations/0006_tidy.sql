INSERT INTO `guards` (`ok`) SELECT 2 FROM `restores` WHERE `state` IN ('uploading', 'running', 'paused', 'cancelling', 'cancel-failed') OR (`state` = 'failed' AND `wrote` = 1 AND `id` = (SELECT max(`id`) FROM `restores`));
--> statement-breakpoint
UPDATE `exports` SET `state` = 'failed', `failure` = 'replaced', `finished_at` = CAST(unixepoch('subsec') * 1000 AS integer), `updated_at` = CAST(unixepoch('subsec') * 1000 AS integer) WHERE `state` = 'running' OR (`state` = 'ready' AND (`copy_url` IS NULL OR `copy_state` = 'open'));
--> statement-breakpoint
DELETE FROM `library_changes`;
--> statement-breakpoint
UPDATE `jobs` SET `state` = 'done', `claim_expires` = NULL, `wait_reason` = NULL, `attempt_generation` = NULL, `attempt_supplied` = NULL, `stale_requeues` = 0 WHERE `state` <> 'done' AND `kind` = 'export' AND `export_id` IN (SELECT `id` FROM `exports` WHERE `state` = 'failed');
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
	CONSTRAINT "jobs_values_check" CHECK("kind" in ('fetch', 'digest', 'x_verify', 'related_pick', 'tidy', 'export', 'restore') and "state" in ('queued', 'running', 'done')),
	CONSTRAINT "jobs_subject_check" CHECK(("item_id" is not null) = ("kind" in ('fetch', 'digest', 'x_verify', 'related_pick', 'tidy')) and ("export_id" is not null) = ("kind" = 'export') and ("restore_id" is not null) = ("kind" = 'restore')),
	CONSTRAINT "jobs_address_check" CHECK(("address" is not null) = ("kind" in ('fetch', 'x_verify')))
);
--> statement-breakpoint
INSERT INTO `sqlite_sequence` (`name`, `seq`) SELECT '__new_jobs', `seq` FROM `sqlite_sequence` WHERE `name` = 'jobs';
--> statement-breakpoint
INSERT INTO `__new_jobs` (`id`, `kind`, `item_id`, `export_id`, `restore_id`, `address`, `state`, `attempts`, `stale_requeues`, `attempt_generation`, `next_attempt_at`, `claim_expires`, `wait_reason`, `attempt_supplied`) SELECT `id`, `kind`, `item_id`, `export_id`, `restore_id`, `address`, `state`, `attempts`, `stale_requeues`, `attempt_generation`, `next_attempt_at`, `claim_expires`, `wait_reason`, `attempt_supplied` FROM `jobs`;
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
CREATE TABLE `tidyings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` integer NOT NULL,
	`steps` text NOT NULL,
	`undone_at` integer,
	CONSTRAINT "tidyings_steps_check" CHECK(case when json_valid("steps") then json_type("steps") = 'object' else 0 end)
);
--> statement-breakpoint
CREATE TABLE `tidied_items` (
	`tidying_id` integer NOT NULL,
	`item_id` integer NOT NULL,
	`digest_id` integer,
	`topic_id` integer,
	`tag_ids` text NOT NULL,
	PRIMARY KEY(`tidying_id`, `item_id`),
	FOREIGN KEY (`tidying_id`) REFERENCES `tidyings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`topic_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `tidied_items_item` ON `tidied_items` (`item_id`);
--> statement-breakpoint
DROP TABLE `catalog_version`;
