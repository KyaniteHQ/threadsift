CREATE INDEX `items_posted_at_id` ON `items` (`posted_at`,`id`);
--> statement-breakpoint
INSERT INTO `mirror_notes` (`sequence`, `kind`, `subject_id`, `retry_at`, `conflict_path`) SELECT null, 'item', `id`, 0, null FROM `items` WHERE exists (select 1 from `vault_settings`) ON CONFLICT (`kind`, `subject_id`) DO UPDATE SET `sequence` = excluded.`sequence`, `retry_at` = 0;
