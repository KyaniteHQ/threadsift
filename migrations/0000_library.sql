CREATE TABLE `agent_tokens` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`digest` text NOT NULL,
	`created_at` integer NOT NULL,
	`last_used_at` integer,
	`scopes` text NOT NULL,
	`daily_budget` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agent_tokens_digest_unique` ON `agent_tokens` (`digest`);
--> statement-breakpoint
CREATE TABLE `ai_settings_revision` (
	`id` integer PRIMARY KEY NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "ai_settings_revision_is_one_row" CHECK("ai_settings_revision"."id" = 1),
	CONSTRAINT "ai_settings_revision_not_negative" CHECK("ai_settings_revision"."revision" >= 0)
);
--> statement-breakpoint
CREATE TABLE `topics` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `topics_key_unique` ON `topics` (`key`);
--> statement-breakpoint
CREATE TABLE `items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source` text NOT NULL,
	`kind` text NOT NULL,
	`normalized_url` text NOT NULL,
	`original_url` text NOT NULL,
	`saved_at` integer NOT NULL,
	`title` text,
	`author` text,
	`community` text,
	`post_text` text,
	`post_text_key` text,
	`posted_at` integer,
	`fetched_at` integer,
	`topic_id` integer,
	`generation` integer DEFAULT 0 NOT NULL,
	`reason` text,
	`fetch_result` text,
	`x_note` text,
	`added_by_token` integer,
	`article_words` integer constraint items_article_words_check check (article_words is null or (kind = 'article' and typeof(article_words) = 'integer' and article_words > 0)),
	`reading_progress` integer constraint items_reading_progress_check check (reading_progress is null or (typeof(reading_progress) = 'integer' and reading_progress between 1 and 100)),
	`resurfaced_on` integer constraint items_resurfaced_on_check check (resurfaced_on is null or (typeof(resurfaced_on) = 'integer' and resurfaced_on % 86400000 = 0)),
	`read_to_end` integer DEFAULT false NOT NULL,
	`digest_marker` text constraint items_digest_marker_check check (digest_marker is null or digest_marker in ('key-refused', 'provider-down', 'text-refused', 'answer-unusable', 'model-unusable', 'provider-unset', 'text-unreadable', 'text-too-long', 'text-empty', 'gave-up', 'interrupted')),
	FOREIGN KEY (`topic_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "items_post_text_check" CHECK("items"."post_text" is null or "items"."post_text_key" is null),
	CONSTRAINT "items_reason_check" CHECK("items"."reason" in ('timeout', 'network', 'gave-up', 'rate-limited')),
	CONSTRAINT "items_source_kind_check" CHECK("items"."source" is (case "items"."kind" when 'reddit-post' then 'reddit' when 'reddit-comment' then 'reddit' when 'x-post' then 'x' when 'github-repo' then 'github' when 'article' then 'article' when 'link' then 'other' end))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `items_id_source` ON `items` (`id`,`source`);
--> statement-breakpoint
CREATE UNIQUE INDEX `items_normalized_url_unique` ON `items` (`normalized_url`);
--> statement-breakpoint
CREATE INDEX `items_post_text_key` ON `items` (`post_text_key`);
--> statement-breakpoint
CREATE INDEX `items_saved_at_id` ON `items` (`saved_at`,`id`);
--> statement-breakpoint
CREATE INDEX `items_topic` ON `items` (`topic_id`);
--> statement-breakpoint
CREATE INDEX `items_posted_at_id` ON `items` (`posted_at`,`id`);
--> statement-breakpoint
CREATE INDEX `items_resurfaced_on` ON `items` (`resurfaced_on`,`saved_at`,`id`) WHERE "items"."resurfaced_on" is not null;
--> statement-breakpoint
CREATE TABLE `ai_tasks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`inputs` text NOT NULL,
	`input_revision` integer NOT NULL,
	`executor` text NOT NULL,
	`provider` text,
	`model` text,
	`attempts` integer NOT NULL,
	`deadline` integer NOT NULL,
	`state` text NOT NULL,
	`result` text,
	`refusal` text,
	`status` integer,
	`item_id` integer,
	`callback_hash` text,
	`job_id` integer,
	`context` text,
	`sent_at` integer,
	`answered_at` integer,
	`answer_refusals` integer DEFAULT 0 NOT NULL,
	`purpose` text DEFAULT 'work' NOT NULL,
	`release` integer CONSTRAINT `ai_tasks_purpose_check` CHECK (`purpose` in ('work', 'verify', 'release-wake') and (`purpose` = 'release-wake') = (`release` is not null)),
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ai_tasks_executor_state` ON `ai_tasks` (`executor`,`state`);
--> statement-breakpoint
CREATE INDEX `ai_tasks_item` ON `ai_tasks` (`item_id`);
--> statement-breakpoint
CREATE INDEX `ai_tasks_job` ON `ai_tasks` (`job_id`);
--> statement-breakpoint
CREATE TABLE `bookmark_window` (
	`id` integer PRIMARY KEY NOT NULL,
	`pages` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "bookmark_window_is_one_row" CHECK("bookmark_window"."id" = 1),
	CONSTRAINT "bookmark_window_pages" CHECK(length("bookmark_window"."pages") between 1 and 62000
        and "bookmark_window"."pages" not glob '*[^0-9,;]*'
        and "bookmark_window"."pages" not glob '[,;]*'
        and "bookmark_window"."pages" not glob '*[,;]'
        and "bookmark_window"."pages" not glob '*[,;][,;]*'
        and length("bookmark_window"."pages") - length(replace("bookmark_window"."pages", ';', '')) < 20)
);
--> statement-breakpoint
CREATE TABLE `catalog_version` (
	`id` integer PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "catalog_is_one_row" CHECK("catalog_version"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `database_identity` (
	`id` integer PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`no_older_on` integer,
	CONSTRAINT "database_identity_is_one_row" CHECK("database_identity"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `tags` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tags_key_unique` ON `tags` (`key`);
--> statement-breakpoint
CREATE TABLE `declined_tag_pairs` (
	`low_id` integer NOT NULL,
	`high_id` integer NOT NULL,
	PRIMARY KEY(`low_id`, `high_id`),
	FOREIGN KEY (`low_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`high_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "declined_tag_pairs_order" CHECK("declined_tag_pairs"."low_id" < "declined_tag_pairs"."high_id")
);
--> statement-breakpoint
CREATE INDEX `declined_tag_pairs_high` ON `declined_tag_pairs` (`high_id`);
--> statement-breakpoint
CREATE TABLE `declined_topic_pairs` (
	`low_id` integer NOT NULL,
	`high_id` integer NOT NULL,
	PRIMARY KEY(`low_id`, `high_id`),
	FOREIGN KEY (`low_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`high_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "declined_topic_pairs_order" CHECK("declined_topic_pairs"."low_id" < "declined_topic_pairs"."high_id")
);
--> statement-breakpoint
CREATE INDEX `declined_topic_pairs_high` ON `declined_topic_pairs` (`high_id`);
--> statement-breakpoint
CREATE TABLE `digests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_id` integer NOT NULL,
	`title` text NOT NULL,
	`summary` text NOT NULL,
	`key_points` text NOT NULL,
	`comments_read` integer,
	`task_id` integer,
	`provider` text,
	`model` text,
	`generation` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`task_id`) REFERENCES `ai_tasks`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "digests_key_points_check" CHECK(case when json_valid("digests"."key_points") then json_type("digests"."key_points") = 'array' else 0 end)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `digests_item` ON `digests` (`item_id`);
--> statement-breakpoint
CREATE TABLE `digest_x_posts` (
	`item_id` integer NOT NULL,
	`id` text NOT NULL,
	PRIMARY KEY(`item_id`, `id`),
	FOREIGN KEY (`item_id`) REFERENCES `digests`(`item_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `disagreement_pins` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`low_item_id` integer NOT NULL,
	`high_item_id` integer NOT NULL,
	`low_digest` integer NOT NULL,
	`high_digest` integer NOT NULL,
	`reason` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`low_item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`high_item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "disagreement_pins_order" CHECK("disagreement_pins"."low_item_id" < "disagreement_pins"."high_item_id"),
	CONSTRAINT "disagreement_pins_reason" CHECK("disagreement_pins"."reason" <> '')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `disagreement_pins_pair` ON `disagreement_pins` (`low_item_id`,`high_item_id`);
--> statement-breakpoint
CREATE INDEX `disagreement_pins_high` ON `disagreement_pins` (`high_item_id`);
--> statement-breakpoint
CREATE TABLE `exports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`state` text NOT NULL,
	`created_at` integer NOT NULL,
	`finished_at` integer,
	`stream` text DEFAULT '' NOT NULL,
	`cursor` integer DEFAULT 0 NOT NULL,
	`entries` integer DEFAULT 0 NOT NULL,
	`data_bytes` integer DEFAULT 0 NOT NULL,
	`dir_bytes` integer DEFAULT 0 NOT NULL,
	`tail_bytes` integer DEFAULT 0 NOT NULL,
	`parts` integer DEFAULT 0 NOT NULL,
	`tally` text DEFAULT '{}' NOT NULL,
	`failure` text,
	`updated_at` integer NOT NULL,
	`changes_from` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "exports_values_check" CHECK("exports"."state" in ('running', 'ready', 'failed', 'removing', 'expired'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `exports_one_live` ON `exports` (1) WHERE "exports"."state" in ('running', 'ready');
--> statement-breakpoint
CREATE INDEX `exports_state` ON `exports` (`state`);
--> statement-breakpoint
CREATE TABLE `file_cleaning` (
	`id` integer PRIMARY KEY NOT NULL,
	`cursor` text,
	`object_cursor` text,
	`mapping_cursor` text,
	CONSTRAINT "file_cleaning_is_one_row" CHECK("file_cleaning"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `github_cooldown` (
	`id` integer PRIMARY KEY NOT NULL,
	`until` integer NOT NULL,
	CONSTRAINT "github_cooldown_is_one_row" CHECK("github_cooldown"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `github_repos` (
	`item_id` integer PRIMARY KEY NOT NULL,
	`description` text,
	`stars` integer NOT NULL,
	`language` text,
	`license` text,
	`topics` text NOT NULL,
	`pushed_at` integer,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `github_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`sealed_token` text NOT NULL,
	CONSTRAINT "github_settings_is_one_row" CHECK("github_settings"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `grok_bot_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`webhook_url` text NOT NULL,
	`sealed_key` text NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "grok_bot_settings_is_one_row" CHECK("grok_bot_settings"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `guards` (
	`ok` integer NOT NULL,
	CONSTRAINT "guards_write" CHECK("guards"."ok" <> 0),
	CONSTRAINT "guards_restore" CHECK("guards"."ok" <> 2),
	CONSTRAINT "guards_outcome" CHECK("guards"."ok" <> 3),
	CONSTRAINT "guards_budget" CHECK("guards"."ok" <> 4)
);
--> statement-breakpoint
CREATE TABLE `highlights` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_id` integer NOT NULL,
	`comment_id` text,
	`exact` text NOT NULL,
	`prefix` text NOT NULL,
	`suffix` text NOT NULL,
	`hint` integer NOT NULL,
	`created_at` integer NOT NULL,
	`status` text NOT NULL,
	`start` integer,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "highlights_start_when_attached" CHECK(("highlights"."status" = 'attached') = ("highlights"."start" is not null))
);
--> statement-breakpoint
CREATE INDEX `highlights_created_at` ON `highlights` (`created_at`);
--> statement-breakpoint
CREATE INDEX `highlights_item` ON `highlights` (`item_id`);
--> statement-breakpoint
CREATE TABLE `proposals` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`reason` text,
	`state` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT "proposals_values_check" CHECK("proposals"."kind" in ('tag-merge', 'topic-merge', 'highlight-lost', 'overview-gap', 'items-disagree') and "proposals"."state" in ('open', 'rejected', 'accepted')),
	CONSTRAINT "proposals_reason" CHECK(case when "proposals"."kind" in ('tag-merge', 'topic-merge') or ("proposals"."kind" = 'items-disagree' and "proposals"."state" <> 'accepted') then length(coalesce("proposals"."reason", '')) > 0 else "proposals"."reason" is null end)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `proposals_id_kind` ON `proposals` (`id`,`kind`);
--> statement-breakpoint
CREATE INDEX `proposals_state` ON `proposals` (`state`,`id`);
--> statement-breakpoint
CREATE TABLE `highlight_lost_proposals` (
	`proposal_id` integer PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`highlight_id` integer NOT NULL,
	FOREIGN KEY (`proposal_id`,`kind`) REFERENCES `proposals`(`id`,`kind`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`highlight_id`) REFERENCES `highlights`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "highlight_lost_proposals_kind" CHECK("highlight_lost_proposals"."kind" = 'highlight-lost')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `highlight_lost_proposals_highlight` ON `highlight_lost_proposals` (`highlight_id`);
--> statement-breakpoint
CREATE TABLE `imports` (
	`name` text PRIMARY KEY NOT NULL,
	`cursor` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `instance_look` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `item_aliases` (
	`normalized_url` text PRIMARY KEY NOT NULL,
	`address` text NOT NULL,
	`item_id` integer NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `item_aliases_item` ON `item_aliases` (`item_id`);
--> statement-breakpoint
CREATE TABLE `restores` (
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
	`part_manifest` text,
	`parts_released` integer DEFAULT false NOT NULL,
	`generation_files` integer DEFAULT false NOT NULL,
	CONSTRAINT "restores_values_check" CHECK("restores"."state" in ('uploading', 'running', 'paused', 'cancelling', 'cancel-failed', 'failed', 'done', 'cancelled')),
	CONSTRAINT "restores_wrote_check" CHECK("restores"."wrote" in (0, 1)),
	CONSTRAINT "restores_failure_check" CHECK(("restores"."failure" is not null) = ("restores"."state" = 'failed')),
	CONSTRAINT "restores_finished_check" CHECK(("restores"."finished_at" is not null) = ("restores"."state" in ('done', 'cancelled'))),
	CONSTRAINT "restores_phase_check" CHECK("restores"."state" = 'cancelled' or ("restores"."phase" = 'undoing') = ("restores"."state" in ('cancelling', 'cancel-failed')))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `restores_one_open` ON `restores` (1) WHERE "restores"."state" in ('uploading', 'running', 'paused', 'cancelling', 'cancel-failed');
--> statement-breakpoint
CREATE TABLE `item_file_objects` (
	`id` text PRIMARY KEY NOT NULL,
	`restore_id` integer NOT NULL,
	`key` text NOT NULL,
	`published` integer DEFAULT false NOT NULL,
	`absent` integer NOT NULL,
	FOREIGN KEY (`restore_id`) REFERENCES `restores`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "item_file_objects_id" CHECK(length("item_file_objects"."id") = 32 and "item_file_objects"."id" not glob '*[^0-9a-f]*'),
	CONSTRAINT "item_file_objects_key" CHECK("item_file_objects"."key" glob 'items/[1-9]*/?*'),
	CONSTRAINT "item_file_objects_published" CHECK("item_file_objects"."published" in (0, 1)),
	CONSTRAINT "item_file_objects_absent" CHECK("item_file_objects"."absent" in (0, 1))
);
--> statement-breakpoint
CREATE INDEX `item_file_objects_copies` ON `item_file_objects` (`key`,`restore_id`);
--> statement-breakpoint
CREATE INDEX `item_file_objects_run` ON `item_file_objects` (`restore_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `item_file_objects_current` ON `item_file_objects` (`restore_id`,`key`) WHERE "item_file_objects"."published" = 1;
--> statement-breakpoint
CREATE TABLE `item_revisions` (
	`item_id` integer PRIMARY KEY NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `item_tags` (
	`item_id` integer NOT NULL,
	`tag_id` integer NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `item_tags_item_tag` ON `item_tags` (`item_id`,`tag_id`);
--> statement-breakpoint
CREATE INDEX `item_tags_tag` ON `item_tags` (`tag_id`);
--> statement-breakpoint
CREATE TABLE `items_disagree_proposals` (
	`proposal_id` integer PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`from_item_id` integer NOT NULL,
	`into_item_id` integer NOT NULL,
	`from_digest` integer NOT NULL,
	`into_digest` integer NOT NULL,
	FOREIGN KEY (`proposal_id`,`kind`) REFERENCES `proposals`(`id`,`kind`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`from_item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`into_item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "items_disagree_proposals_distinct" CHECK("items_disagree_proposals"."from_item_id" <> "items_disagree_proposals"."into_item_id"),
	CONSTRAINT "items_disagree_proposals_kind" CHECK("items_disagree_proposals"."kind" = 'items-disagree')
);
--> statement-breakpoint
CREATE INDEX `items_disagree_proposals_from` ON `items_disagree_proposals` (`from_item_id`);
--> statement-breakpoint
CREATE INDEX `items_disagree_proposals_into` ON `items_disagree_proposals` (`into_item_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `items_disagree_proposals_pair` ON `items_disagree_proposals` (min(`from_item_id`, `into_item_id`), max(`from_item_id`, `into_item_id`));
--> statement-breakpoint
CREATE TABLE `jobs` (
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
	`next_attempt_at` integer NOT NULL,
	`claim_expires` integer,
	`wait_reason` text,
	`single_call` text,
	`attempt_supplied` integer constraint jobs_attempt_supplied_check check (attempt_supplied is null or kind = 'digest'),
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`topic_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`export_id`) REFERENCES `exports`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`restore_id`) REFERENCES `restores`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "jobs_values_check" CHECK("jobs"."kind" in ('fetch', 'digest', 'x_verify', 'topic_overview', 'related_pick', 'proposals', 'topic_proposals', 'disagreement_proposals', 'export', 'restore') and "jobs"."state" in ('queued', 'running', 'done')),
	CONSTRAINT "jobs_subject_check" CHECK(case case "jobs"."kind" when 'fetch' then 'item' when 'digest' then 'item' when 'x_verify' then 'item' when 'related_pick' then 'item' when 'topic_overview' then 'topic' when 'proposals' then 'library' when 'topic_proposals' then 'library' when 'disagreement_proposals' then 'library' when 'export' then 'export' when 'restore' then 'restore' end when 'item' then ("jobs"."item_id" is not null and "jobs"."topic_id" is null and "jobs"."export_id" is null and "jobs"."restore_id" is null) when 'topic' then ("jobs"."item_id" is null and "jobs"."topic_id" is not null and "jobs"."export_id" is null and "jobs"."restore_id" is null) when 'library' then ("jobs"."item_id" is null and "jobs"."topic_id" is null and "jobs"."export_id" is null and "jobs"."restore_id" is null) when 'export' then ("jobs"."item_id" is null and "jobs"."topic_id" is null and "jobs"."export_id" is not null and "jobs"."restore_id" is null) when 'restore' then ("jobs"."item_id" is null and "jobs"."topic_id" is null and "jobs"."export_id" is null and "jobs"."restore_id" is not null) else 1 end),
	CONSTRAINT "jobs_address_check" CHECK(("jobs"."address" is not null) = ("jobs"."kind" in ('fetch', 'x_verify'))),
	CONSTRAINT "jobs_single_call_check" CHECK("jobs"."single_call" is null or ("jobs"."single_call" in ('unspent', 'spent') and "jobs"."kind" = 'related_pick'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `jobs_one_open_per_item_kind` ON `jobs` (`item_id`,`kind`) WHERE "jobs"."state" <> 'done' and "jobs"."item_id" is not null;
--> statement-breakpoint
CREATE UNIQUE INDEX `jobs_one_open_overview_per_topic` ON `jobs` (`topic_id`) WHERE "jobs"."state" <> 'done' and "jobs"."topic_id" is not null;
--> statement-breakpoint
CREATE UNIQUE INDEX `jobs_one_open_library_run` ON `jobs` (`kind`) WHERE "jobs"."state" <> 'done' and "jobs"."kind" in ('proposals', 'topic_proposals', 'disagreement_proposals');
--> statement-breakpoint
CREATE INDEX `jobs_by_item` ON `jobs` (`item_id`,`kind`);
--> statement-breakpoint
CREATE INDEX `jobs_state_next_attempt` ON `jobs` (`state`,`next_attempt_at`);
--> statement-breakpoint
CREATE TABLE `library_changes` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`table_name` text NOT NULL,
	`row_key` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `library_changes_table_seq` ON `library_changes` (`table_name`,`seq`);
--> statement-breakpoint
CREATE TABLE `log_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` integer NOT NULL,
	`action` text NOT NULL,
	`title` text,
	`path` text,
	`topic` text,
	`tags` text,
	`added` integer,
	`removed` integer,
	`picks` integer,
	`merged_from` text,
	`merged_into` text,
	`moved` integer,
	`item_id` integer,
	`topic_id` integer,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`topic_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "log_entries_action_check" CHECK("log_entries"."action" in ('ingest', 'digest', 'topic', 'overview', 'related', 'merge', 'merge-topic', 'vault-file-skipped', 'vault-file-conflict')),
	CONSTRAINT "log_entries_vault_path" CHECK(("log_entries"."path" is not null) = ("log_entries"."action" in ('vault-file-skipped', 'vault-file-conflict')))
);
--> statement-breakpoint
CREATE INDEX `log_entries_at` ON `log_entries` (`at`);
--> statement-breakpoint
CREATE INDEX `log_entries_item` ON `log_entries` (`item_id`);
--> statement-breakpoint
CREATE INDEX `log_entries_topic` ON `log_entries` (`topic_id`);
--> statement-breakpoint
CREATE TABLE `log_start` (
	`id` integer PRIMARY KEY NOT NULL,
	`started_at` integer NOT NULL,
	CONSTRAINT "log_start_is_one_row" CHECK("log_start"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `media` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_id` integer NOT NULL,
	`kind` text NOT NULL,
	`role` text DEFAULT 'photo' NOT NULL,
	`source_url` text NOT NULL,
	`final_url` text,
	`position` integer NOT NULL,
	`alt` text DEFAULT '' NOT NULL,
	`width` integer,
	`height` integer,
	`outcome` text NOT NULL,
	`reason` text,
	`file_key` text,
	`content_type` text,
	`size` integer,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "media_role_check" CHECK("media"."role" in ('photo', 'author-picture')),
	CONSTRAINT "media_picture_is_image" CHECK("media"."role" = 'photo' or "media"."kind" = 'image'),
	CONSTRAINT "media_video_is_linked" CHECK(("media"."kind" = 'video') = ("media"."outcome" = 'linked')),
	CONSTRAINT "media_failed_has_reason" CHECK(("media"."outcome" = 'failed') = ("media"."reason" is not null)),
	CONSTRAINT "media_stored_has_file" CHECK(("media"."outcome" = 'stored') = ("media"."file_key" is not null and "media"."content_type" is not null and "media"."size" is not null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `media_item_source` ON `media` (`item_id`,`kind`,`source_url`);
--> statement-breakpoint
CREATE UNIQUE INDEX `media_file_key` ON `media` (`file_key`);
--> statement-breakpoint
CREATE TABLE `merge_runs` (
	`proposal_id` integer PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`cursor` integer,
	`moved` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`failed_runs` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`proposal_id`,`kind`) REFERENCES `proposals`(`id`,`kind`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "merge_runs_kind" CHECK("merge_runs"."kind" in ('tag-merge', 'topic-merge'))
);
--> statement-breakpoint
CREATE TABLE `mirror_files` (
	`path` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`subject_key` integer NOT NULL,
	`sequence` integer NOT NULL,
	`sha` text,
	CONSTRAINT "mirror_files_kind" CHECK("mirror_files"."kind" in ('item', 'topic', 'index', 'log', 'log-month')),
	CONSTRAINT "mirror_files_subject_key" CHECK(typeof("mirror_files"."subject_key") = 'integer' and case "mirror_files"."kind" when 'item' then "mirror_files"."subject_key" > 0 when 'topic' then "mirror_files"."subject_key" > 0 when 'index' then "mirror_files"."subject_key" = 0 when 'log' then "mirror_files"."subject_key" = 0 when 'log-month' then "mirror_files"."subject_key" between 1 and 999912 and "mirror_files"."subject_key" % 100 between 1 and 12 end)
);
--> statement-breakpoint
CREATE TABLE `mirror_notes` (
	`sequence` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`subject_key` integer NOT NULL,
	`retry_at` integer DEFAULT 0 NOT NULL,
	`conflict_path` text,
	CONSTRAINT "mirror_notes_kind" CHECK("mirror_notes"."kind" in ('item', 'topic', 'index', 'log', 'log-month')),
	CONSTRAINT "mirror_notes_subject_key" CHECK(typeof("mirror_notes"."subject_key") = 'integer' and case "mirror_notes"."kind" when 'item' then "mirror_notes"."subject_key" > 0 when 'topic' then "mirror_notes"."subject_key" > 0 when 'index' then "mirror_notes"."subject_key" = 0 when 'log' then "mirror_notes"."subject_key" = 0 when 'log-month' then "mirror_notes"."subject_key" between 1 and 999912 and "mirror_notes"."subject_key" % 100 between 1 and 12 end),
	CONSTRAINT "mirror_notes_retry" CHECK("mirror_notes"."retry_at" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mirror_notes_subject` ON `mirror_notes` (`kind`,`subject_key`);
--> statement-breakpoint
CREATE TABLE `notes` (
	`item_id` integer PRIMARY KEY NOT NULL,
	`body` text,
	`revision` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `notes_updated_at` ON `notes` (`updated_at`);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`digest` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `openrouter_connect_transactions` (
	`state_digest` text PRIMARY KEY NOT NULL,
	`session_digest` text NOT NULL,
	`sealed_verifier` text NOT NULL,
	`model` text NOT NULL,
	`expected_revision` integer NOT NULL,
	`public_origin` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`session_digest`) REFERENCES `sessions`(`digest`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "openrouter_connect_revision_not_negative" CHECK("openrouter_connect_transactions"."expected_revision" >= 0),
	CONSTRAINT "openrouter_connect_expires_after_created" CHECK("openrouter_connect_transactions"."expires_at" > "openrouter_connect_transactions"."created_at")
);
--> statement-breakpoint
CREATE INDEX `openrouter_connect_expires_at` ON `openrouter_connect_transactions` (`expires_at`);
--> statement-breakpoint
CREATE INDEX `openrouter_connect_session` ON `openrouter_connect_transactions` (`session_digest`);
--> statement-breakpoint
CREATE TABLE `overview_gap_proposals` (
	`proposal_id` integer PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`topic_id` integer NOT NULL,
	FOREIGN KEY (`proposal_id`,`kind`) REFERENCES `proposals`(`id`,`kind`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`topic_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "overview_gap_proposals_kind" CHECK("overview_gap_proposals"."kind" = 'overview-gap')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `overview_gap_proposals_topic` ON `overview_gap_proposals` (`topic_id`);
--> statement-breakpoint
CREATE TABLE `owner` (
	`id` integer PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`key_digest` text,
	CONSTRAINT "owner_is_one_row" CHECK("owner"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `pending_owner_keys` (
	`flow` text PRIMARY KEY NOT NULL,
	`key_digest` text NOT NULL,
	`proof_digest` text NOT NULL,
	`revoke_tokens` integer NOT NULL,
	CONSTRAINT "pending_owner_key_flow" CHECK("pending_owner_keys"."flow" in ('setup', 'reset', 'change')),
	CONSTRAINT "pending_owner_key_revoke" CHECK("pending_owner_keys"."revoke_tokens" in (0, 1) and ("pending_owner_keys"."flow" = 'reset' or "pending_owner_keys"."revoke_tokens" = 0))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pending_owner_keys_key_digest_unique` ON `pending_owner_keys` (`key_digest`);
--> statement-breakpoint
CREATE TABLE `pending_pages` (
	`item_id` integer PRIMARY KEY NOT NULL,
	`address` text NOT NULL,
	`page` text NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `pins` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`from_key` text NOT NULL,
	`from_name` text NOT NULL,
	`into_tag_id` integer,
	`into_topic_id` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`into_tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`into_topic_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "pins_subject_check" CHECK(case "pins"."kind" when 'tag-merge' then ("pins"."into_tag_id" is not null and "pins"."into_topic_id" is null) when 'topic-merge' then ("pins"."into_tag_id" is null and "pins"."into_topic_id" is not null) else 1 end),
	CONSTRAINT "pins_values_check" CHECK("pins"."kind" in ('tag-merge', 'topic-merge'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pins_kind_key` ON `pins` (`kind`,`from_key`);
--> statement-breakpoint
CREATE INDEX `pins_into` ON `pins` (`into_tag_id`);
--> statement-breakpoint
CREATE INDEX `pins_into_topic` ON `pins` (`into_topic_id`);
--> statement-breakpoint
CREATE TABLE `reddit_account` (
	`id` integer PRIMARY KEY NOT NULL,
	`sealed_session` text NOT NULL,
	`state` text NOT NULL,
	`state_at` integer NOT NULL,
	`limited_until` integer,
	`busy_until` integer,
	`busy_job` integer,
	`busy_attempt` integer,
	`queue_head` integer,
	`last_request_at` integer,
	`refused_count` integer DEFAULT 0 NOT NULL,
	`refused_threads` text DEFAULT '[]' NOT NULL,
	`refusals_cleared_at` integer,
	`window_remaining` integer,
	`window_resets_at` integer,
	`connected_at` integer NOT NULL,
	CONSTRAINT "reddit_account_is_one_row" CHECK("reddit_account"."id" = 1),
	CONSTRAINT "reddit_account_state" CHECK("reddit_account"."state" in ('connected', 'expired')),
	CONSTRAINT "reddit_account_refused_count" CHECK("reddit_account"."refused_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE `reddit_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`archive_fill` integer NOT NULL,
	CONSTRAINT "reddit_settings_is_one_row" CHECK("reddit_settings"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `related_items` (
	`item_id` integer NOT NULL,
	`related_id` integer NOT NULL,
	`position` integer NOT NULL,
	`reason` text NOT NULL,
	PRIMARY KEY(`item_id`, `related_id`),
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`related_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "related_items_distinct" CHECK("related_items"."item_id" <> "related_items"."related_id"),
	CONSTRAINT "related_items_position_range" CHECK("related_items"."position" between 0 and 4),
	CONSTRAINT "related_items_reason" CHECK(length("related_items"."reason") > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `related_items_position` ON `related_items` (`item_id`,`position`);
--> statement-breakpoint
CREATE INDEX `related_items_related` ON `related_items` (`related_id`);
--> statement-breakpoint
CREATE TABLE `restore_changes` (
	`table_name` text NOT NULL,
	`row_key` text NOT NULL,
	`pass` integer NOT NULL,
	PRIMARY KEY(`table_name`, `row_key`)
);
--> statement-breakpoint
CREATE TABLE `scheduled_runs` (
	`task` text PRIMARY KEY NOT NULL,
	`last_run_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `search_parts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_id` integer NOT NULL,
	`kind` text NOT NULL,
	`body` text NOT NULL,
	`highlight_id` integer,
	`folded` text,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`highlight_id`) REFERENCES `highlights`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `search_parts_highlight` ON `search_parts` (`highlight_id`);
--> statement-breakpoint
CREATE INDEX `search_parts_item` ON `search_parts` (`item_id`);
--> statement-breakpoint
CREATE INDEX `search_parts_pending` ON `search_parts` (`id`) WHERE "search_parts"."folded" is null;
--> statement-breakpoint
CREATE TABLE `settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`base_url` text,
	`model` text,
	`sealed_key` text,
	`effort` text,
	`cli_choice` text,
	CONSTRAINT "settings_is_one_row" CHECK("settings"."id" = 1),
	CONSTRAINT "settings_http_columns" CHECK("settings"."provider" not in ('openai-compatible', 'openrouter', 'anthropic', 'openai', 'xai') or ("settings"."base_url" is not null and "settings"."model" is not null and "settings"."cli_choice" is null and ("settings"."sealed_key" is not null or "settings"."provider" in ('openai-compatible')))),
	CONSTRAINT "settings_binding_columns" CHECK("settings"."provider" not in ('workers-ai') or ("settings"."base_url" is null and "settings"."sealed_key" is null and "settings"."model" is not null and "settings"."effort" is null and "settings"."cli_choice" is null)),
	CONSTRAINT "settings_cli_columns" CHECK("settings"."provider" not in ('claude-code', 'codex') or ("settings"."base_url" is null and "settings"."sealed_key" is null and "settings"."cli_choice" is not null and "settings"."cli_choice" in ('recommended', 'cli-defaults', 'custom') and (("settings"."cli_choice" = 'custom' and ("settings"."model" is not null or "settings"."effort" is not null)) or ("settings"."cli_choice" <> 'custom' and "settings"."model" is null and "settings"."effort" is null)))),
	CONSTRAINT "settings_bot_columns" CHECK("settings"."provider" not in ('grok-bot') or ("settings"."base_url" is null and "settings"."model" is null and "settings"."sealed_key" is null and "settings"."effort" is null and "settings"."cli_choice" is null)),
	CONSTRAINT "settings_no_empty_text" CHECK(("settings"."model" is null or "settings"."model" <> '') and ("settings"."sealed_key" is null or "settings"."sealed_key" <> '') and ("settings"."effort" is null or "settings"."effort" <> '')),
	CONSTRAINT "settings_effort_provider" CHECK("settings"."effort" is null or "settings"."provider" in ('openrouter', 'anthropic', 'xai', 'claude-code', 'codex'))
);
--> statement-breakpoint
CREATE TABLE `spent_reset_codes` (
	`digest` text PRIMARY KEY NOT NULL,
	`spent_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `supplied_digests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_id` integer NOT NULL,
	`title` text NOT NULL,
	`topic` text NOT NULL,
	`tags` text NOT NULL,
	`summary` text NOT NULL,
	`key_points` text NOT NULL,
	`kept_comments` text NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "supplied_digests_lists_check" CHECK(case when json_valid("supplied_digests"."tags") then json_type("supplied_digests"."tags") = 'array' else 0 end and case when json_valid("supplied_digests"."key_points") then json_type("supplied_digests"."key_points") = 'array' else 0 end and case when json_valid("supplied_digests"."kept_comments") then json_type("supplied_digests"."kept_comments") = 'array' else 0 end)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `supplied_digests_item` ON `supplied_digests` (`item_id`);
--> statement-breakpoint
CREATE TABLE `tag_merge_proposals` (
	`proposal_id` integer PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`from_tag_id` integer NOT NULL,
	`into_tag_id` integer NOT NULL,
	FOREIGN KEY (`proposal_id`,`kind`) REFERENCES `proposals`(`id`,`kind`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`from_tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`into_tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "tag_merge_proposals_distinct" CHECK("tag_merge_proposals"."from_tag_id" <> "tag_merge_proposals"."into_tag_id"),
	CONSTRAINT "tag_merge_proposals_kind" CHECK("tag_merge_proposals"."kind" = 'tag-merge')
);
--> statement-breakpoint
CREATE INDEX `tag_merge_proposals_from` ON `tag_merge_proposals` (`from_tag_id`);
--> statement-breakpoint
CREATE INDEX `tag_merge_proposals_into` ON `tag_merge_proposals` (`into_tag_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `tag_merge_proposals_pair` ON `tag_merge_proposals` (min(`from_tag_id`, `into_tag_id`), max(`from_tag_id`, `into_tag_id`));
--> statement-breakpoint
CREATE TABLE `thread_comments` (
	`item_id` integer NOT NULL,
	`source` text NOT NULL,
	`generation` integer NOT NULL,
	`position` integer NOT NULL,
	`id` text NOT NULL,
	`parent_id` text,
	`depth` integer NOT NULL,
	`kind` text NOT NULL,
	`author` text,
	`body` text,
	`score` integer,
	`posted_at` integer,
	`eligible` integer NOT NULL,
	`kept` integer DEFAULT false NOT NULL,
	`by_author` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`item_id`, `generation`, `position`),
	FOREIGN KEY (`item_id`,`source`) REFERENCES `items`(`id`,`source`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "thread_comments_source_check" CHECK("thread_comments"."source" in ('reddit', 'x'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `thread_comments_id` ON `thread_comments` (`item_id`,`generation`,`id`);
--> statement-breakpoint
CREATE TABLE `threads` (
	`item_id` integer NOT NULL,
	`source` text NOT NULL,
	`generation` integer NOT NULL,
	`reported` integer,
	`archived_at` integer,
	`linked_url` text,
	`post_link` text,
	`x_api_read` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`item_id`, `generation`),
	FOREIGN KEY (`item_id`,`source`) REFERENCES `items`(`id`,`source`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "threads_source_check" CHECK("threads"."source" in ('reddit', 'x')),
	CONSTRAINT "threads_reddit_columns" CHECK("threads"."source" = 'reddit' or ("threads"."linked_url" is null and "threads"."post_link" is null and "threads"."archived_at" is null)),
	CONSTRAINT "threads_x_columns" CHECK("threads"."source" = 'x' or "threads"."x_api_read" = 0)
);
--> statement-breakpoint
CREATE TABLE `threadsift_bot` (
	`id` integer PRIMARY KEY NOT NULL,
	`auto_install` integer DEFAULT true NOT NULL,
	`version` text,
	`skill_version` text,
	`refused` text,
	`reported_at` integer,
	`token_id` integer REFERENCES agent_tokens(id) ON DELETE set null,
	`expected_release` integer,
	CONSTRAINT "threadsift_bot_is_one_row" CHECK("threadsift_bot"."id" = 1),
	CONSTRAINT "threadsift_bot_reported" CHECK(("threadsift_bot"."version" is null) = ("threadsift_bot"."skill_version" is null) and ("threadsift_bot"."version" is null) = ("threadsift_bot"."reported_at" is null) and ("threadsift_bot"."version" is not null or "threadsift_bot"."refused" is null))
);
--> statement-breakpoint
CREATE TABLE `topic_checks` (
	`topic_id` integer PRIMARY KEY NOT NULL,
	`members` text NOT NULL,
	`checked_at` integer NOT NULL,
	FOREIGN KEY (`topic_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `topic_merge_proposals` (
	`proposal_id` integer PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`from_topic_id` integer NOT NULL,
	`into_topic_id` integer NOT NULL,
	FOREIGN KEY (`proposal_id`,`kind`) REFERENCES `proposals`(`id`,`kind`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`from_topic_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`into_topic_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "topic_merge_proposals_distinct" CHECK("topic_merge_proposals"."from_topic_id" <> "topic_merge_proposals"."into_topic_id"),
	CONSTRAINT "topic_merge_proposals_kind" CHECK("topic_merge_proposals"."kind" = 'topic-merge')
);
--> statement-breakpoint
CREATE INDEX `topic_merge_proposals_from` ON `topic_merge_proposals` (`from_topic_id`);
--> statement-breakpoint
CREATE INDEX `topic_merge_proposals_into` ON `topic_merge_proposals` (`into_topic_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `topic_merge_proposals_pair` ON `topic_merge_proposals` (min(`from_topic_id`, `into_topic_id`), max(`from_topic_id`, `into_topic_id`));
--> statement-breakpoint
CREATE TABLE `topic_pages` (
	`topic_id` integer PRIMARY KEY NOT NULL,
	`overview` text,
	`revision` integer NOT NULL,
	`built_from` text NOT NULL,
	`failure` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`topic_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `vault_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`mode` text DEFAULT 'github' NOT NULL,
	`folder` text,
	`repository` text,
	`branch` text,
	`sealed_token` text,
	`lease_until` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` integer DEFAULT 0 NOT NULL,
	`rate_failures` integer DEFAULT 0 NOT NULL,
	`scan_pending` integer DEFAULT true NOT NULL,
	`wiki_pending` integer DEFAULT true NOT NULL,
	`item_note_format` integer DEFAULT 0 NOT NULL,
	`lease_claim` text DEFAULT '' NOT NULL,
	CONSTRAINT "vault_settings_one_row" CHECK("vault_settings"."id" = 1),
	CONSTRAINT "vault_settings_target" CHECK(("vault_settings"."mode" = 'github' and "vault_settings"."repository" is not null and "vault_settings"."branch" is not null and "vault_settings"."sealed_token" is not null and "vault_settings"."folder" is null)
        or ("vault_settings"."mode" = 'folder' and "vault_settings"."folder" is not null and substr("vault_settings"."folder", 1, 1) = '/' and "vault_settings"."repository" is null and "vault_settings"."branch" is null and "vault_settings"."sealed_token" is null))
);
--> statement-breakpoint
CREATE TABLE `x_api_item_spend` (
	`item_id` integer NOT NULL,
	`day` text NOT NULL,
	`micros` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`item_id`, `day`),
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "x_api_item_spend_micros" CHECK("x_api_item_spend"."micros" >= 0)
);
--> statement-breakpoint
CREATE TABLE `x_api_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`sealed_token` text,
	`item_limit_micros` integer DEFAULT 1000000 NOT NULL,
	`day_limit_micros` integer DEFAULT 3000000 NOT NULL,
	`check_limit_micros` integer DEFAULT 5000000 NOT NULL,
	CONSTRAINT "x_api_settings_is_one_row" CHECK("x_api_settings"."id" = 1),
	CONSTRAINT "x_api_settings_limits" CHECK("x_api_settings"."item_limit_micros" > 0 and "x_api_settings"."day_limit_micros" >= "x_api_settings"."item_limit_micros")
);
--> statement-breakpoint
CREATE TABLE `x_api_spend` (
	`day` text PRIMARY KEY NOT NULL,
	`micros` integer DEFAULT 0 NOT NULL,
	`posts` integer DEFAULT 0 NOT NULL,
	`users` integer DEFAULT 0 NOT NULL,
	`x_posts` integer,
	`check_micros` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "x_api_spend_counts" CHECK("x_api_spend"."micros" >= 0 and "x_api_spend"."posts" >= 0 and "x_api_spend"."users" >= 0)
);
--> statement-breakpoint
CREATE TABLE `x_authors` (
	`item_id` integer NOT NULL,
	`handle` text NOT NULL,
	`display_name` text,
	`picture_media_id` integer,
	PRIMARY KEY(`item_id`, `handle`),
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`picture_media_id`) REFERENCES `media`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `x_authors_picture` ON `x_authors` (`picture_media_id`);
--> statement-breakpoint
CREATE TABLE `x_checks` (
	`id` integer PRIMARY KEY NOT NULL,
	`trigger` text NOT NULL,
	`run` text NOT NULL,
	`state` text NOT NULL,
	`job_id` text,
	`job_name` text,
	`started_at` integer NOT NULL,
	`touched_at` integer NOT NULL,
	`ended_at` integer,
	`slice` text DEFAULT 'all' NOT NULL,
	`bound` text,
	`ids` integer DEFAULT 0 NOT NULL,
	`looked` integer DEFAULT 0 NOT NULL,
	`removed` integer DEFAULT 0 NOT NULL,
	`refreshed` integer DEFAULT 0 NOT NULL,
	`cursor` text,
	`downloaded_at` integer,
	`attempts` integer DEFAULT 0 NOT NULL,
	`reserved_micros` integer DEFAULT 0 NOT NULL,
	`reserved_day` text,
	`balance_micros` integer,
	`reason` text,
	CONSTRAINT "x_checks_id" CHECK("x_checks"."id" in (1, 2)),
	CONSTRAINT "x_checks_trigger" CHECK(("x_checks"."trigger" = 'manual') = ("x_checks"."id" = 2)),
	CONSTRAINT "x_checks_job_name" CHECK(("x_checks"."trigger" = 'schedule') = ("x_checks"."job_name" is not null)),
	CONSTRAINT "x_checks_state" CHECK("x_checks"."state" in ('claimed', 'running', 'done', 'failed')),
	CONSTRAINT "x_checks_slice" CHECK("x_checks"."slice" in ('all', 'old', 'recent') and ("x_checks"."slice" = 'all') = ("x_checks"."bound" is null)),
	CONSTRAINT "x_checks_reason" CHECK("x_checks"."reason" is null or "x_checks"."reason" in ('over-limit', 'timed-out', 'job-failed', 'job-conflict', 'upload-refused', 'upload-expired', 'download-expired', 'download-failed', 'result-unreadable', 'secret-missing', 'not-configured', 'api-key-rejected', 'api-not-enrolled', 'api-ip-blocked', 'api-out-of-credits', 'api-rate-limited', 'api-refused', 'api-unreachable', 'api-answer-refused')),
	CONSTRAINT "x_checks_claimed" CHECK("x_checks"."state" <> 'claimed' or ("x_checks"."trigger" = 'schedule' and "x_checks"."job_id" is null and "x_checks"."ended_at" is null)),
	CONSTRAINT "x_checks_running" CHECK("x_checks"."state" <> 'running' or ("x_checks"."ended_at" is null and ("x_checks"."trigger" = 'manual') = ("x_checks"."job_id" is null))),
	CONSTRAINT "x_checks_ended" CHECK(("x_checks"."state" in ('done', 'failed')) = ("x_checks"."ended_at" is not null)),
	CONSTRAINT "x_checks_failed" CHECK(("x_checks"."state" = 'failed') = ("x_checks"."reason" is not null)),
	CONSTRAINT "x_checks_manual" CHECK("x_checks"."trigger" = 'schedule' or ("x_checks"."job_id" is null and "x_checks"."slice" = 'all' and "x_checks"."reserved_micros" = 0)),
	CONSTRAINT "x_checks_trigger_columns" CHECK(("x_checks"."trigger" = 'manual' or "x_checks"."cursor" is null) and ("x_checks"."trigger" = 'schedule' or "x_checks"."downloaded_at" is null)),
	CONSTRAINT "x_checks_counts" CHECK("x_checks"."ids" >= 0 and "x_checks"."looked" >= 0 and "x_checks"."removed" >= 0 and "x_checks"."refreshed" >= 0 and "x_checks"."attempts" >= 0 and "x_checks"."reserved_micros" >= 0),
	CONSTRAINT "x_checks_reservation" CHECK("x_checks"."reserved_micros" = 0 or "x_checks"."reserved_day" is not null)
);
--> statement-breakpoint
CREATE TABLE `x_posts` (
	`item_id` integer NOT NULL,
	`id` text NOT NULL,
	`role` text NOT NULL,
	`position` integer NOT NULL,
	`author` text NOT NULL,
	`posted_at` integer,
	`start` integer,
	`length` integer,
	PRIMARY KEY(`item_id`, `id`),
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "x_posts_role_check" CHECK("x_posts"."role" in ('post', 'quoted', 'follow-up')),
	CONSTRAINT "x_posts_span" CHECK("x_posts"."start" >= 0 and "x_posts"."length" >= 0 and ("x_posts"."length" is null or "x_posts"."start" is not null))
);
--> statement-breakpoint
CREATE TABLE `x_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`reader` text NOT NULL,
	CONSTRAINT "x_settings_is_one_row" CHECK("x_settings"."id" = 1),
	CONSTRAINT "x_settings_reader" CHECK("x_settings"."reader" in ('auto', 'grok-bot', 'x-api'))
);
--> statement-breakpoint
CREATE TABLE `x_verifications` (
	`item_id` integer PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	`thread` text NOT NULL,
	`digest` text,
	`judged` text NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE VIRTUAL TABLE `search_index` USING fts5(
	body,
	content = 'search_parts',
	content_rowid = 'id',
	tokenize = 'unicode61 remove_diacritics 2'
);
--> statement-breakpoint
CREATE VIRTUAL TABLE `search_words` USING fts5(
	folded,
	content = 'search_parts',
	content_rowid = 'id',
	tokenize = 'unicode61 remove_diacritics 2 categories ''L* N* Co M*'''
);
--> statement-breakpoint
CREATE TRIGGER `library_changes_topics_insert` AFTER INSERT ON `topics` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topics', json_array(NEW.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_topics_update` AFTER UPDATE ON `topics` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topics', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topics', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_topics_delete` AFTER DELETE ON `topics` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topics', json_array(OLD.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_items_insert` AFTER INSERT ON `items` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'files', json_array(NEW.`post_text_key`) WHERE NEW.`post_text_key` IS NOT NULL;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_items_update` AFTER UPDATE ON `items` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'files', json_array(NEW.`post_text_key`) WHERE NEW.`post_text_key` IS NOT NULL AND OLD.`post_text_key` IS NOT NEW.`post_text_key`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_items_delete` AFTER DELETE ON `items` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_items_insert` AFTER INSERT ON `items` BEGIN
	INSERT INTO `item_revisions` (`item_id`) VALUES (NEW.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_items_update` AFTER UPDATE OF `id`, `source`, `kind`, `normalized_url`, `original_url`, `saved_at`, `title`, `author`, `community`, `article_words`, `post_text`, `post_text_key`, `posted_at`, `fetched_at`, `topic_id`, `generation`, `digest_marker`, `reason`, `fetch_result`, `x_note`, `added_by_token` ON `items` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`id`, NEW.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_items_linked` AFTER UPDATE OF `title`, `source`, `generation` ON `items` WHEN OLD.`title` IS NOT NEW.`title` OR OLD.`source` IS NOT NEW.`source` OR OLD.`generation` IS NOT NEW.`generation` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (SELECT `item_id` FROM `related_items` WHERE `related_id` IN (NEW.`id`));
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_ai_tasks_insert` AFTER INSERT ON `ai_tasks` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'ai_tasks', json_array(NEW.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_ai_tasks_update` AFTER UPDATE ON `ai_tasks` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'ai_tasks', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'ai_tasks', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_ai_tasks_delete` AFTER DELETE ON `ai_tasks` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'ai_tasks', json_array(OLD.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_bookmark_window_insert` AFTER INSERT ON `bookmark_window` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'bookmark_window', json_array(NEW.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_bookmark_window_update` AFTER UPDATE ON `bookmark_window` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'bookmark_window', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'bookmark_window', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_bookmark_window_delete` AFTER DELETE ON `bookmark_window` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'bookmark_window', json_array(OLD.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_catalog_version_insert` AFTER INSERT ON `catalog_version` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'catalog_version', json_array(NEW.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_catalog_version_update` AFTER UPDATE ON `catalog_version` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'catalog_version', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'catalog_version', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_catalog_version_delete` AFTER DELETE ON `catalog_version` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'catalog_version', json_array(OLD.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_tags_insert` AFTER INSERT ON `tags` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'tags', json_array(NEW.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_tags_update` AFTER UPDATE ON `tags` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'tags', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'tags', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_tags_delete` AFTER DELETE ON `tags` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'tags', json_array(OLD.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_declined_tag_pairs_insert` AFTER INSERT ON `declined_tag_pairs` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'declined_tag_pairs', json_array(NEW.`low_id`, NEW.`high_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_declined_tag_pairs_update` AFTER UPDATE ON `declined_tag_pairs` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'declined_tag_pairs', json_array(NEW.`low_id`, NEW.`high_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'declined_tag_pairs', json_array(OLD.`low_id`, OLD.`high_id`) WHERE (OLD.`low_id` IS NOT NEW.`low_id` OR OLD.`high_id` IS NOT NEW.`high_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_declined_tag_pairs_delete` AFTER DELETE ON `declined_tag_pairs` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'declined_tag_pairs', json_array(OLD.`low_id`, OLD.`high_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_declined_topic_pairs_insert` AFTER INSERT ON `declined_topic_pairs` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'declined_topic_pairs', json_array(NEW.`low_id`, NEW.`high_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_declined_topic_pairs_update` AFTER UPDATE ON `declined_topic_pairs` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'declined_topic_pairs', json_array(NEW.`low_id`, NEW.`high_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'declined_topic_pairs', json_array(OLD.`low_id`, OLD.`high_id`) WHERE (OLD.`low_id` IS NOT NEW.`low_id` OR OLD.`high_id` IS NOT NEW.`high_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_declined_topic_pairs_delete` AFTER DELETE ON `declined_topic_pairs` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'declined_topic_pairs', json_array(OLD.`low_id`, OLD.`high_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_digests_insert` AFTER INSERT ON `digests` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digests', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'ai_tasks', json_array(NEW.`task_id`) WHERE NEW.`task_id` IS NOT NULL;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_digests_update` AFTER UPDATE ON `digests` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digests', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digests', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`) WHERE OLD.`item_id` IS NOT NEW.`item_id`;
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'ai_tasks', json_array(NEW.`task_id`) WHERE NEW.`task_id` IS NOT NULL;
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'ai_tasks', json_array(OLD.`task_id`) WHERE OLD.`task_id` IS NOT NULL AND OLD.`task_id` IS NOT NEW.`task_id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_digests_delete` AFTER DELETE ON `digests` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digests', json_array(OLD.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'ai_tasks', json_array(OLD.`task_id`) WHERE OLD.`task_id` IS NOT NULL;
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_digests_insert` AFTER INSERT ON `digests` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (NEW.`item_id`);
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (SELECT `item_id` FROM `related_items` WHERE `related_id` IN (NEW.`item_id`));
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_digests_update` AFTER UPDATE ON `digests` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`, NEW.`item_id`);
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (SELECT `item_id` FROM `related_items` WHERE `related_id` IN (OLD.`item_id`, NEW.`item_id`));
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_digests_delete` AFTER DELETE ON `digests` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`);
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (SELECT `item_id` FROM `related_items` WHERE `related_id` IN (OLD.`item_id`));
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_digest_x_posts_insert` AFTER INSERT ON `digest_x_posts` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digest_x_posts', json_array(NEW.`item_id`, NEW.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_digest_x_posts_update` AFTER UPDATE ON `digest_x_posts` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digest_x_posts', json_array(NEW.`item_id`, NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digest_x_posts', json_array(OLD.`item_id`, OLD.`id`) WHERE (OLD.`item_id` IS NOT NEW.`item_id` OR OLD.`id` IS NOT NEW.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_digest_x_posts_delete` AFTER DELETE ON `digest_x_posts` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digest_x_posts', json_array(OLD.`item_id`, OLD.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_disagreement_pins_insert` AFTER INSERT ON `disagreement_pins` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'disagreement_pins', json_array(NEW.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_disagreement_pins_update` AFTER UPDATE ON `disagreement_pins` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'disagreement_pins', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'disagreement_pins', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_disagreement_pins_delete` AFTER DELETE ON `disagreement_pins` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'disagreement_pins', json_array(OLD.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_github_repos_insert` AFTER INSERT ON `github_repos` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'github_repos', json_array(NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_github_repos_update` AFTER UPDATE ON `github_repos` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'github_repos', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'github_repos', json_array(OLD.`item_id`) WHERE OLD.`item_id` IS NOT NEW.`item_id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_github_repos_delete` AFTER DELETE ON `github_repos` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'github_repos', json_array(OLD.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_github_repos_insert` AFTER INSERT ON `github_repos` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_github_repos_update` AFTER UPDATE ON `github_repos` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`, NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_github_repos_delete` AFTER DELETE ON `github_repos` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_highlights_insert` AFTER INSERT ON `highlights` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'highlights', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_highlights_update` AFTER UPDATE ON `highlights` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'highlights', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'highlights', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`) WHERE OLD.`item_id` IS NOT NEW.`item_id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_highlights_delete` AFTER DELETE ON `highlights` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'highlights', json_array(OLD.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_highlights_insert` AFTER INSERT ON `highlights` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_highlights_update` AFTER UPDATE ON `highlights` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`, NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_highlights_delete` AFTER DELETE ON `highlights` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_proposals_insert` AFTER INSERT ON `proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'proposals', json_array(NEW.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_proposals_update` AFTER UPDATE ON `proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'proposals', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'proposals', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_proposals_delete` AFTER DELETE ON `proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'proposals', json_array(OLD.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_highlight_lost_proposals_insert` AFTER INSERT ON `highlight_lost_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'highlight_lost_proposals', json_array(NEW.`proposal_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_highlight_lost_proposals_update` AFTER UPDATE ON `highlight_lost_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'highlight_lost_proposals', json_array(NEW.`proposal_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'highlight_lost_proposals', json_array(OLD.`proposal_id`) WHERE OLD.`proposal_id` IS NOT NEW.`proposal_id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_highlight_lost_proposals_delete` AFTER DELETE ON `highlight_lost_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'highlight_lost_proposals', json_array(OLD.`proposal_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `highlight_lost_proposals_gone` AFTER DELETE ON `highlight_lost_proposals` BEGIN
	DELETE FROM `proposals` WHERE `id` = OLD.`proposal_id` AND `state` <> 'accepted';
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_imports_insert` AFTER INSERT ON `imports` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'imports', json_array(NEW.`name`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_imports_update` AFTER UPDATE ON `imports` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'imports', json_array(NEW.`name`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'imports', json_array(OLD.`name`) WHERE OLD.`name` IS NOT NEW.`name`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_imports_delete` AFTER DELETE ON `imports` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'imports', json_array(OLD.`name`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_item_aliases_insert` AFTER INSERT ON `item_aliases` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_aliases', json_array(NEW.`normalized_url`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_item_aliases_update` AFTER UPDATE ON `item_aliases` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_aliases', json_array(NEW.`normalized_url`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_aliases', json_array(OLD.`normalized_url`) WHERE OLD.`normalized_url` IS NOT NEW.`normalized_url`;
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`) WHERE OLD.`item_id` IS NOT NEW.`item_id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_item_aliases_delete` AFTER DELETE ON `item_aliases` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_aliases', json_array(OLD.`normalized_url`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER restores_initial_layout
BEFORE INSERT ON restores
WHEN NEW.generation_files <> 0 OR NEW.parts_released <> 0 OR NEW.phase GLOB 'generation-*'
  OR (NEW.part_manifest IS NOT NULL AND (NEW.state <> 'uploading' OR NEW.part_manifest <> '{}'))
BEGIN
  SELECT RAISE(ABORT, 'Invalid initial Restore layout');
END;
--> statement-breakpoint
CREATE TRIGGER restores_frozen_upload
BEFORE UPDATE ON restores
WHEN (OLD.state <> 'uploading' AND NEW.state = 'uploading')
  OR (OLD.state <> 'uploading' AND (NEW.part_manifest IS NOT OLD.part_manifest OR NEW.generation_files <> OLD.generation_files))
  OR (OLD.state = 'uploading' AND OLD.part_manifest IS NOT NULL AND NEW.state = 'failed' AND NEW.parts_released <> 1)
  OR (OLD.state = 'uploading' AND NEW.state <> 'running' AND NEW.generation_files <> 0)
  OR (OLD.state = 'uploading' AND NEW.state <> 'uploading' AND NEW.part_manifest IS NOT OLD.part_manifest)
  OR (NEW.generation_files = 0 AND NEW.phase GLOB 'generation-*')
  OR (NEW.generation_files = 1 AND NEW.state IN ('running','paused','done','failed')
      AND NEW.phase NOT IN ('generation-check','generation-tables','generation-files','generation-search','generation-highlights','generation-finish'))
  OR NEW.generation_files NOT IN (0, 1) OR NEW.parts_released NOT IN (0, 1)
  OR (NEW.generation_files <> 0 AND NEW.part_manifest IS NULL)
  OR (NEW.state = 'running' AND NEW.parts_released = 1)
  OR ((OLD.part_manifest IS NULL) <> (NEW.part_manifest IS NULL))
  OR (OLD.state = 'uploading' AND NEW.state = 'uploading' AND OLD.part_manifest IS NOT NULL AND NEW.part_manifest IS OLD.part_manifest)
  OR (OLD.state = 'uploading' AND NEW.state = 'running' AND OLD.part_manifest IS NULL AND NEW.phase <> 'check')
  OR (OLD.state = 'uploading' AND NEW.state = 'running' AND OLD.part_manifest IS NOT NULL
      AND (NEW.generation_files <> 1 OR NEW.phase <> 'generation-check' OR NEW.part_manifest IS NOT OLD.part_manifest))
  OR (OLD.parts_released = 1 AND NEW.parts_released <> 1)
BEGIN
  SELECT RAISE(ABORT, 'Restore upload is frozen');
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_item_tags_insert` AFTER INSERT ON `item_tags` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_tags', json_array(NEW.`item_id`, NEW.`tag_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_tags', json_array(`item_id`, `tag_id`) FROM `item_tags` WHERE `item_id` = NEW.`item_id` ORDER BY rowid;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_item_tags_update` AFTER UPDATE ON `item_tags` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_tags', json_array(NEW.`item_id`, NEW.`tag_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_tags', json_array(OLD.`item_id`, OLD.`tag_id`) WHERE (OLD.`item_id` IS NOT NEW.`item_id` OR OLD.`tag_id` IS NOT NEW.`tag_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_tags', json_array(`item_id`, `tag_id`) FROM `item_tags` WHERE `item_id` = NEW.`item_id` ORDER BY rowid;
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_tags', json_array(`item_id`, `tag_id`) FROM `item_tags` WHERE `item_id` = OLD.`item_id` AND OLD.`item_id` IS NOT NEW.`item_id` ORDER BY rowid;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_item_tags_delete` AFTER DELETE ON `item_tags` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_tags', json_array(OLD.`item_id`, OLD.`tag_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_tags', json_array(`item_id`, `tag_id`) FROM `item_tags` WHERE `item_id` = OLD.`item_id` ORDER BY rowid;
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_item_tags_insert` AFTER INSERT ON `item_tags` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_item_tags_update` AFTER UPDATE ON `item_tags` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`, NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_item_tags_delete` AFTER DELETE ON `item_tags` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_items_disagree_proposals_insert` AFTER INSERT ON `items_disagree_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items_disagree_proposals', json_array(NEW.`proposal_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_items_disagree_proposals_update` AFTER UPDATE ON `items_disagree_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items_disagree_proposals', json_array(NEW.`proposal_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items_disagree_proposals', json_array(OLD.`proposal_id`) WHERE OLD.`proposal_id` IS NOT NEW.`proposal_id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_items_disagree_proposals_delete` AFTER DELETE ON `items_disagree_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items_disagree_proposals', json_array(OLD.`proposal_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `items_disagree_proposals_gone` AFTER DELETE ON `items_disagree_proposals` BEGIN
	DELETE FROM `proposals` WHERE `id` = OLD.`proposal_id` AND `state` <> 'accepted';
END;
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
CREATE TRIGGER `library_changes_log_entries_insert` AFTER INSERT ON `log_entries` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'log_entries', json_array(NEW.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_log_entries_update` AFTER UPDATE ON `log_entries` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'log_entries', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'log_entries', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_log_entries_delete` AFTER DELETE ON `log_entries` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'log_entries', json_array(OLD.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_log_start_insert` AFTER INSERT ON `log_start` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'log_start', json_array(NEW.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_log_start_update` AFTER UPDATE ON `log_start` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'log_start', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'log_start', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_log_start_delete` AFTER DELETE ON `log_start` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'log_start', json_array(OLD.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_media_insert` AFTER INSERT ON `media` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'media', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'files', json_array(NEW.`file_key`) WHERE NEW.`file_key` IS NOT NULL;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_media_update` AFTER UPDATE ON `media` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'media', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'media', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`) WHERE OLD.`item_id` IS NOT NEW.`item_id`;
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'files', json_array(NEW.`file_key`) WHERE NEW.`file_key` IS NOT NULL AND OLD.`file_key` IS NOT NEW.`file_key`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_media_delete` AFTER DELETE ON `media` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'media', json_array(OLD.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_media_insert` AFTER INSERT ON `media` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_media_update` AFTER UPDATE ON `media` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`, NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_media_delete` AFTER DELETE ON `media` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_notes_insert` AFTER INSERT ON `notes` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'notes', json_array(NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_notes_update` AFTER UPDATE ON `notes` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'notes', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'notes', json_array(OLD.`item_id`) WHERE OLD.`item_id` IS NOT NEW.`item_id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_notes_delete` AFTER DELETE ON `notes` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'notes', json_array(OLD.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_notes_insert` AFTER INSERT ON `notes` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_notes_update` AFTER UPDATE ON `notes` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`, NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_notes_delete` AFTER DELETE ON `notes` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_overview_gap_proposals_insert` AFTER INSERT ON `overview_gap_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'overview_gap_proposals', json_array(NEW.`proposal_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_overview_gap_proposals_update` AFTER UPDATE ON `overview_gap_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'overview_gap_proposals', json_array(NEW.`proposal_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'overview_gap_proposals', json_array(OLD.`proposal_id`) WHERE OLD.`proposal_id` IS NOT NEW.`proposal_id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_overview_gap_proposals_delete` AFTER DELETE ON `overview_gap_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'overview_gap_proposals', json_array(OLD.`proposal_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `overview_gap_proposals_gone` AFTER DELETE ON `overview_gap_proposals` BEGIN
	DELETE FROM `proposals` WHERE `id` = OLD.`proposal_id` AND `state` <> 'accepted';
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_pending_pages_insert` AFTER INSERT ON `pending_pages` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_pending_pages_update` AFTER UPDATE ON `pending_pages` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`) WHERE OLD.`item_id` IS NOT NEW.`item_id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_pending_pages_delete` AFTER DELETE ON `pending_pages` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_pins_insert` AFTER INSERT ON `pins` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'pins', json_array(NEW.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_pins_update` AFTER UPDATE ON `pins` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'pins', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'pins', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_pins_delete` AFTER DELETE ON `pins` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'pins', json_array(OLD.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_reddit_settings_insert` AFTER INSERT ON `reddit_settings` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'reddit_settings', json_array(NEW.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_reddit_settings_update` AFTER UPDATE ON `reddit_settings` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'reddit_settings', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'reddit_settings', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_reddit_settings_delete` AFTER DELETE ON `reddit_settings` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'reddit_settings', json_array(OLD.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_related_items_insert` AFTER INSERT ON `related_items` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'related_items', json_array(NEW.`item_id`, NEW.`related_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_related_items_update` AFTER UPDATE ON `related_items` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'related_items', json_array(NEW.`item_id`, NEW.`related_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'related_items', json_array(OLD.`item_id`, OLD.`related_id`) WHERE (OLD.`item_id` IS NOT NEW.`item_id` OR OLD.`related_id` IS NOT NEW.`related_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_related_items_delete` AFTER DELETE ON `related_items` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'related_items', json_array(OLD.`item_id`, OLD.`related_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_related_items_insert` AFTER INSERT ON `related_items` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_related_items_update` AFTER UPDATE ON `related_items` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`, NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_related_items_delete` AFTER DELETE ON `related_items` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `search_parts_delete` AFTER DELETE ON `search_parts` BEGIN
	INSERT INTO `search_index`(`search_index`, rowid, body) VALUES ('delete', old.id, old.body);
END;
--> statement-breakpoint
CREATE TRIGGER `search_parts_insert` AFTER INSERT ON `search_parts` BEGIN
	INSERT INTO `search_index`(rowid, body) VALUES (new.id, new.body);
END;
--> statement-breakpoint
CREATE TRIGGER `search_parts_write_once` BEFORE UPDATE OF `body`, `folded` ON `search_parts` WHEN new.`body` IS NOT old.`body` OR new.`folded` IS NULL OR old.`folded` IS NOT NULL BEGIN
	SELECT RAISE(ABORT, 'search_parts: a body never changes, and only a part with no folded text gets it, once');
END;
--> statement-breakpoint
CREATE TRIGGER `search_parts_words_insert` AFTER INSERT ON `search_parts` WHEN new.`folded` IS NOT NULL BEGIN
	INSERT INTO `search_words`(rowid, `folded`) VALUES (new.id, new.`folded`);
END;
--> statement-breakpoint
CREATE TRIGGER `search_parts_words_fold` AFTER UPDATE OF `folded` ON `search_parts` BEGIN
	INSERT INTO `search_words`(rowid, `folded`) VALUES (new.id, new.`folded`);
END;
--> statement-breakpoint
CREATE TRIGGER `search_parts_words_delete` AFTER DELETE ON `search_parts` WHEN old.`folded` IS NOT NULL BEGIN
	INSERT INTO `search_words`(`search_words`, rowid, `folded`) VALUES ('delete', old.id, old.`folded`);
END;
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
CREATE TRIGGER `library_changes_supplied_digests_insert` AFTER INSERT ON `supplied_digests` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'supplied_digests', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_supplied_digests_update` AFTER UPDATE ON `supplied_digests` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'supplied_digests', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'supplied_digests', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`) WHERE OLD.`item_id` IS NOT NEW.`item_id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_supplied_digests_delete` AFTER DELETE ON `supplied_digests` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'supplied_digests', json_array(OLD.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_tag_merge_proposals_insert` AFTER INSERT ON `tag_merge_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'tag_merge_proposals', json_array(NEW.`proposal_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_tag_merge_proposals_update` AFTER UPDATE ON `tag_merge_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'tag_merge_proposals', json_array(NEW.`proposal_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'tag_merge_proposals', json_array(OLD.`proposal_id`) WHERE OLD.`proposal_id` IS NOT NEW.`proposal_id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_tag_merge_proposals_delete` AFTER DELETE ON `tag_merge_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'tag_merge_proposals', json_array(OLD.`proposal_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `tag_merge_proposals_gone` AFTER DELETE ON `tag_merge_proposals` BEGIN
	DELETE FROM `proposals` WHERE `id` = OLD.`proposal_id` AND `state` <> 'accepted';
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_thread_comments_insert` AFTER INSERT ON `thread_comments` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'thread_comments', json_array(NEW.`item_id`, NEW.`generation`, NEW.`position`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_thread_comments_update` AFTER UPDATE ON `thread_comments` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'thread_comments', json_array(NEW.`item_id`, NEW.`generation`, NEW.`position`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'thread_comments', json_array(OLD.`item_id`, OLD.`generation`, OLD.`position`) WHERE (OLD.`item_id` IS NOT NEW.`item_id` OR OLD.`generation` IS NOT NEW.`generation` OR OLD.`position` IS NOT NEW.`position`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_thread_comments_delete` AFTER DELETE ON `thread_comments` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'thread_comments', json_array(OLD.`item_id`, OLD.`generation`, OLD.`position`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_thread_comments_delete` AFTER DELETE ON `thread_comments` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`);
END;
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
CREATE TRIGGER `library_changes_topic_checks_insert` AFTER INSERT ON `topic_checks` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_checks', json_array(NEW.`topic_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_topic_checks_update` AFTER UPDATE ON `topic_checks` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_checks', json_array(NEW.`topic_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_checks', json_array(OLD.`topic_id`) WHERE OLD.`topic_id` IS NOT NEW.`topic_id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_topic_checks_delete` AFTER DELETE ON `topic_checks` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_checks', json_array(OLD.`topic_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_topic_merge_proposals_insert` AFTER INSERT ON `topic_merge_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_merge_proposals', json_array(NEW.`proposal_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_topic_merge_proposals_update` AFTER UPDATE ON `topic_merge_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_merge_proposals', json_array(NEW.`proposal_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_merge_proposals', json_array(OLD.`proposal_id`) WHERE OLD.`proposal_id` IS NOT NEW.`proposal_id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_topic_merge_proposals_delete` AFTER DELETE ON `topic_merge_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_merge_proposals', json_array(OLD.`proposal_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `topic_merge_proposals_gone` AFTER DELETE ON `topic_merge_proposals` BEGIN
	DELETE FROM `proposals` WHERE `id` = OLD.`proposal_id` AND `state` <> 'accepted';
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_topic_pages_insert` AFTER INSERT ON `topic_pages` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_pages', json_array(NEW.`topic_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_topic_pages_update` AFTER UPDATE ON `topic_pages` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_pages', json_array(NEW.`topic_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_pages', json_array(OLD.`topic_id`) WHERE OLD.`topic_id` IS NOT NEW.`topic_id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_topic_pages_delete` AFTER DELETE ON `topic_pages` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_pages', json_array(OLD.`topic_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_x_authors_insert` AFTER INSERT ON `x_authors` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'x_authors', json_array(NEW.`item_id`, NEW.`handle`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_x_authors_update` AFTER UPDATE ON `x_authors` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'x_authors', json_array(NEW.`item_id`, NEW.`handle`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'x_authors', json_array(OLD.`item_id`, OLD.`handle`) WHERE (OLD.`item_id` IS NOT NEW.`item_id` OR OLD.`handle` IS NOT NEW.`handle`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_x_authors_delete` AFTER DELETE ON `x_authors` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'x_authors', json_array(OLD.`item_id`, OLD.`handle`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_x_posts_insert` AFTER INSERT ON `x_posts` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'x_posts', json_array(NEW.`item_id`, NEW.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_x_posts_update` AFTER UPDATE ON `x_posts` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'x_posts', json_array(NEW.`item_id`, NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'x_posts', json_array(OLD.`item_id`, OLD.`id`) WHERE (OLD.`item_id` IS NOT NEW.`item_id` OR OLD.`id` IS NOT NEW.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_x_posts_delete` AFTER DELETE ON `x_posts` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'x_posts', json_array(OLD.`item_id`, OLD.`id`);
END;
--> statement-breakpoint
INSERT INTO `ai_settings_revision` (`id`, `revision`) VALUES (1, 0);
--> statement-breakpoint
INSERT INTO `catalog_version` (`id`, `version`) VALUES (1, 0);
--> statement-breakpoint
INSERT INTO `database_identity` (`id`, `value`) VALUES (1, lower(hex(randomblob(16))));
--> statement-breakpoint
INSERT INTO `log_start` (`id`, `started_at`) VALUES (1, CAST(unixepoch('subsec') * 1000 AS integer));
--> statement-breakpoint
INSERT INTO `sqlite_sequence` (`name`, `seq`) VALUES
	('agent_tokens', 0),
	('digests', 0),
	('disagreement_pins', 0),
	('log_entries', 0),
	('media', 0),
	('mirror_notes', 0),
	('pins', 0),
	('proposals', 0),
	('supplied_digests', 0);
