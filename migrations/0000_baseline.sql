CREATE TABLE `agent_tokens` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`name` text NOT NULL,
	`digest` text NOT NULL UNIQUE,
	`created_at` integer NOT NULL,
	`last_used_at` integer,
	`scopes` text NOT NULL,
	`daily_budget` integer,
	`added_day` integer,
	`added_count` integer DEFAULT 0 NOT NULL
) STRICT;
--> statement-breakpoint
CREATE TABLE `ai_settings_revision` (
	`id` integer PRIMARY KEY,
	`revision` integer NOT NULL,
	`language` text constraint ai_settings_language_check check (language glob '[a-z][a-z]') DEFAULT en NOT NULL,
	CONSTRAINT "ai_settings_revision_is_one_row" CHECK("id" = 1),
	CONSTRAINT "ai_settings_revision_not_negative" CHECK("revision" >= 0)
) STRICT;
--> statement-breakpoint
CREATE TABLE `ai_tasks` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`kind` text NOT NULL,
	`inputs` text NOT NULL,
	`input_revision` integer NOT NULL,
	`executor` text NOT NULL,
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
	`purpose` text NOT NULL,
	`release` integer,
	CONSTRAINT `fk_ai_tasks_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE CASCADE,
	CONSTRAINT "ai_tasks_state_check" CHECK("state" in ('running', 'reported', 'done', 'failed')),
	CONSTRAINT "ai_tasks_purpose_check" CHECK("purpose" in ('work', 'verify', 'release-wake') and ("purpose" = 'release-wake') = ("release" is not null))
) STRICT;
--> statement-breakpoint
CREATE TABLE `bookmark_window` (
	`id` integer PRIMARY KEY,
	`pages` text NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "bookmark_window_is_one_row" CHECK("id" = 1),
	CONSTRAINT "bookmark_window_pages" CHECK(length("pages") between 1 and 62000
        and "pages" not glob '*[^0-9,;]*'
        and "pages" not glob '[,;]*'
        and "pages" not glob '*[,;]'
        and "pages" not glob '*[,;][,;]*'
        and length("pages") - length(replace("pages", ';', '')) < 20)
) STRICT;
--> statement-breakpoint
CREATE TABLE `database_identity` (
	`id` integer PRIMARY KEY,
	`value` text NOT NULL,
	CONSTRAINT "database_identity_is_one_row" CHECK("id" = 1)
) STRICT;
--> statement-breakpoint
CREATE TABLE `digest_x_posts` (
	`item_id` integer NOT NULL,
	`id` text NOT NULL,
	CONSTRAINT `digest_x_posts_pk` PRIMARY KEY(`item_id`, `id`),
	CONSTRAINT `fk_digest_x_posts_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE CASCADE
) STRICT;
--> statement-breakpoint
CREATE TABLE `digests` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`item_id` integer NOT NULL,
	`title` text NOT NULL,
	`key_points` text NOT NULL,
	`from_comments` text constraint digests_from_comments_check check (case when json_valid(from_comments) then json_type(from_comments) = 'array' else 0 end) DEFAULT '[]' NOT NULL,
	`comments_read` integer,
	`generation` integer NOT NULL,
	`created_at` integer NOT NULL,
	`language` text,
	`post_language` text,
	CONSTRAINT `fk_digests_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE CASCADE,
	CONSTRAINT "digests_key_points_check" CHECK(case when json_valid("key_points") then json_type("key_points") = 'array' else 0 end)
) STRICT;
--> statement-breakpoint
CREATE TABLE `exports` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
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
	`tally` text NOT NULL,
	`failure` text,
	`updated_at` integer NOT NULL,
	`changes_from` integer NOT NULL,
	`copy_url` text,
	`copy_layout` text,
	`copy_state` text constraint exports_copy_check check ((copy_url is null) = (copy_state is null) and (copy_layout is null) = (copy_state is null) and (copy_state is null or copy_state in ('open', 'good', 'removing', 'removed'))),
	CONSTRAINT "exports_values_check" CHECK("state" in ('running', 'ready', 'failed', 'removing', 'expired'))
) STRICT;
--> statement-breakpoint
CREATE TABLE `file_cleaning` (
	`id` integer PRIMARY KEY,
	`cursor` text,
	`object_cursor` text,
	`mapping_cursor` text,
	CONSTRAINT "file_cleaning_is_one_row" CHECK("id" = 1)
) STRICT;
--> statement-breakpoint
CREATE TABLE `github_cooldown` (
	`id` integer PRIMARY KEY,
	`until` integer NOT NULL,
	CONSTRAINT "github_cooldown_is_one_row" CHECK("id" = 1)
) STRICT;
--> statement-breakpoint
CREATE TABLE `github_repos` (
	`item_id` integer PRIMARY KEY,
	`description` text,
	`stars` integer NOT NULL,
	`language` text,
	`license` text,
	`topics` text NOT NULL,
	`pushed_at` integer,
	CONSTRAINT `fk_github_repos_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE CASCADE,
	CONSTRAINT "github_repos_topics_check" CHECK(case when json_valid("topics") then json_type("topics") = 'array' else 0 end)
) STRICT;
--> statement-breakpoint
CREATE TABLE `github_settings` (
	`id` integer PRIMARY KEY,
	`sealed_token` text NOT NULL,
	CONSTRAINT "github_settings_is_one_row" CHECK("id" = 1)
) STRICT;
--> statement-breakpoint
CREATE TABLE `grok_bot_settings` (
	`id` integer PRIMARY KEY,
	`webhook_url` text NOT NULL,
	`sealed_key` text NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "grok_bot_settings_is_one_row" CHECK("id" = 1)
) STRICT;
--> statement-breakpoint
CREATE TABLE `guards` (
	`ok` integer NOT NULL,
	CONSTRAINT "guards_write" CHECK("ok" <> 0),
	CONSTRAINT "guards_restore" CHECK("ok" <> 2),
	CONSTRAINT "guards_outcome" CHECK("ok" <> 3),
	CONSTRAINT "guards_budget" CHECK("ok" <> 4)
) STRICT;
--> statement-breakpoint
CREATE TABLE `highlights` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`item_id` integer NOT NULL,
	`comment_id` text,
	`exact` text NOT NULL,
	`prefix` text NOT NULL,
	`suffix` text NOT NULL,
	`hint` integer NOT NULL,
	`created_at` integer NOT NULL,
	`status` text NOT NULL,
	`start` integer,
	`note` text,
	`note_revision` integer DEFAULT 0 NOT NULL,
	CONSTRAINT `fk_highlights_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE CASCADE,
	CONSTRAINT "highlights_status_check" CHECK("status" in ('attached', 'gone', 'ambiguous')),
	CONSTRAINT "highlights_start_when_attached" CHECK(("status" = 'attached') = ("start" is not null))
) STRICT;
--> statement-breakpoint
CREATE TABLE `imports` (
	`name` text PRIMARY KEY,
	`cursor` text NOT NULL,
	`updated_at` integer NOT NULL
) STRICT;
--> statement-breakpoint
CREATE TABLE `instance_look` (
	`key` text PRIMARY KEY,
	`value` text NOT NULL
) STRICT;
--> statement-breakpoint
CREATE TABLE `item_aliases` (
	`normalized_url` text PRIMARY KEY,
	`address` text NOT NULL,
	`item_id` integer NOT NULL,
	CONSTRAINT `fk_item_aliases_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE CASCADE
) STRICT;
--> statement-breakpoint
CREATE TABLE `item_file_objects` (
	`id` text PRIMARY KEY,
	`restore_id` integer NOT NULL,
	`key` text NOT NULL,
	`published` integer NOT NULL,
	`absent` integer NOT NULL,
	CONSTRAINT `fk_item_file_objects_restore_id_restores_id_fk` FOREIGN KEY (`restore_id`) REFERENCES `restores`(`id`),
	CONSTRAINT "item_file_objects_id" CHECK(length("id") = 32 and "id" not glob '*[^0-9a-f]*'),
	CONSTRAINT "item_file_objects_key" CHECK("key" glob 'items/[1-9]*/?*'),
	CONSTRAINT "item_file_objects_published" CHECK("published" in (0, 1)),
	CONSTRAINT "item_file_objects_absent" CHECK("absent" in (0, 1))
) STRICT;
--> statement-breakpoint
CREATE TABLE `item_revisions` (
	`item_id` integer PRIMARY KEY,
	`revision` integer DEFAULT 0 NOT NULL,
	CONSTRAINT `fk_item_revisions_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE CASCADE
) STRICT;
--> statement-breakpoint
CREATE TABLE `item_tags` (
	`item_id` integer NOT NULL,
	`tag_id` integer NOT NULL,
	CONSTRAINT `fk_item_tags_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_item_tags_tag_id_tags_id_fk` FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`)
) STRICT;
--> statement-breakpoint
CREATE TABLE `items` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`source` text NOT NULL,
	`kind` text NOT NULL,
	`normalized_url` text NOT NULL UNIQUE,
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
	`digest_marker` text constraint items_digest_marker_check check (digest_marker is null or digest_marker in ('key-refused', 'provider-down', 'text-refused', 'answer-unusable', 'model-unusable', 'provider-unset', 'text-unreadable', 'text-too-long', 'text-empty', 'gave-up', 'interrupted')),
	`opened` integer DEFAULT false NOT NULL,
	`reason` text,
	`fetch_result` text,
	`x_note` text,
	`added_by_token` integer,
	CONSTRAINT `fk_items_topic_id_topics_id_fk` FOREIGN KEY (`topic_id`) REFERENCES `topics`(`id`),
	CONSTRAINT "items_opened_check" CHECK("opened" in (0, 1)),
	CONSTRAINT "items_post_text_check" CHECK("post_text" is null or "post_text_key" is null),
	CONSTRAINT "items_reason_check" CHECK("reason" in ('timeout', 'network', 'gave-up', 'rate-limited')),
	CONSTRAINT "items_source_kind_check" CHECK("source" is (case "kind" when 'reddit-post' then 'reddit' when 'reddit-comment' then 'reddit' when 'x-post' then 'x' when 'github-repo' then 'github' when 'article' then 'article' when 'link' then 'other' end))
) STRICT;
--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`kind` text NOT NULL,
	`item_id` integer,
	`export_id` integer,
	`restore_id` integer,
	`address` text,
	`state` text NOT NULL,
	`attempts` integer NOT NULL,
	`stale_requeues` integer NOT NULL,
	`attempt_generation` integer,
	`attempt_supplied` integer constraint jobs_attempt_supplied_check check (attempt_supplied is null or kind = 'digest'),
	`next_attempt_at` integer NOT NULL,
	`claim_expires` integer,
	`wait_reason` text,
	`claims` integer DEFAULT 2 NOT NULL,
	CONSTRAINT `fk_jobs_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_jobs_export_id_exports_id_fk` FOREIGN KEY (`export_id`) REFERENCES `exports`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_jobs_restore_id_restores_id_fk` FOREIGN KEY (`restore_id`) REFERENCES `restores`(`id`) ON DELETE CASCADE,
	CONSTRAINT "jobs_values_check" CHECK("kind" in ('fetch', 'digest', 'x_verify', 'related_pick', 'tidy', 'export', 'restore') and "state" in ('queued', 'running', 'done')),
	CONSTRAINT "jobs_subject_check" CHECK(("item_id" is not null) = ("kind" in ('fetch', 'digest', 'x_verify', 'related_pick', 'tidy')) and ("export_id" is not null) = ("kind" in ('export')) and ("restore_id" is not null) = ("kind" in ('restore'))),
	CONSTRAINT "jobs_address_check" CHECK(("address" is not null) = ("kind" in ('fetch', 'x_verify')))
) STRICT;
--> statement-breakpoint
CREATE TABLE `library_changes` (
	`seq` integer PRIMARY KEY AUTOINCREMENT,
	`table_name` text NOT NULL,
	`row_key` text NOT NULL
) STRICT;
--> statement-breakpoint
CREATE TABLE `media` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`item_id` integer NOT NULL,
	`role` text NOT NULL,
	`source_url` text NOT NULL,
	`position` integer NOT NULL,
	`alt` text NOT NULL,
	`width` integer,
	`height` integer,
	`outcome` text NOT NULL,
	`file_key` text,
	`content_type` text,
	`size` integer,
	CONSTRAINT `fk_media_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE CASCADE,
	CONSTRAINT "media_outcome_check" CHECK("outcome" in ('stored', 'failed')),
	CONSTRAINT "media_role_check" CHECK("role" in ('photo', 'author-picture')),
	CONSTRAINT "media_stored_has_file" CHECK(("outcome" = 'stored') = ("file_key" is not null and "content_type" is not null and "size" is not null))
) STRICT;
--> statement-breakpoint
CREATE TABLE `notes` (
	`item_id` integer PRIMARY KEY,
	`body` text,
	`revision` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_notes_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE CASCADE
) STRICT;
--> statement-breakpoint
CREATE TABLE `owner` (
	`id` integer PRIMARY KEY,
	`key_digest` text NOT NULL,
	CONSTRAINT "owner_is_one_row" CHECK("id" = 1)
) STRICT;
--> statement-breakpoint
CREATE TABLE `passkeys` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`credential_id` text NOT NULL UNIQUE,
	`public_key` text NOT NULL,
	`counter` integer NOT NULL,
	`origin` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`aaguid` text,
	`transports` text,
	`device_type` text,
	`backed_up` integer,
	`last_used_at` integer,
	CONSTRAINT "passkeys_backed_up_check" CHECK("backed_up" in (0, 1)),
	CONSTRAINT "passkeys_transports_check" CHECK("transports" is null or case when json_valid("transports") then json_type("transports") = 'array' else 0 end)
) STRICT;
--> statement-breakpoint
CREATE TABLE `pending_owner_keys` (
	`flow` text PRIMARY KEY,
	`key_digest` text NOT NULL UNIQUE,
	`proof_digest` text NOT NULL,
	`revoke_tokens` integer NOT NULL,
	CONSTRAINT "pending_owner_key_flow" CHECK("flow" in ('setup', 'reset', 'change')),
	CONSTRAINT "pending_owner_key_revoke" CHECK("revoke_tokens" in (0, 1) and ("flow" = 'reset' or "revoke_tokens" = 0))
) STRICT;
--> statement-breakpoint
CREATE TABLE `pending_pages` (
	`item_id` integer PRIMARY KEY,
	`address` text NOT NULL,
	`page` text NOT NULL,
	CONSTRAINT `fk_pending_pages_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE CASCADE
) STRICT;
--> statement-breakpoint
CREATE TABLE `related_items` (
	`item_id` integer NOT NULL,
	`related_id` integer NOT NULL,
	`position` integer NOT NULL,
	`reason` text NOT NULL,
	`reason_outdated` integer DEFAULT false NOT NULL,
	CONSTRAINT `related_items_pk` PRIMARY KEY(`item_id`, `related_id`),
	CONSTRAINT `fk_related_items_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_related_items_related_id_items_id_fk` FOREIGN KEY (`related_id`) REFERENCES `items`(`id`) ON DELETE CASCADE,
	CONSTRAINT "related_items_reason_outdated_check" CHECK("reason_outdated" in (0, 1)),
	CONSTRAINT "related_items_distinct" CHECK("item_id" <> "related_id"),
	CONSTRAINT "related_items_position_range" CHECK("position" between 0 and 4),
	CONSTRAINT "related_items_reason" CHECK(length("reason") > 0)
) STRICT;
--> statement-breakpoint
CREATE TABLE `restore_changes` (
	`table_name` text NOT NULL,
	`row_key` text NOT NULL,
	`pass` integer NOT NULL,
	CONSTRAINT `restore_changes_pk` PRIMARY KEY(`table_name`, `row_key`)
) STRICT;
--> statement-breakpoint
CREATE TABLE `restores` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`state` text NOT NULL,
	`phase` text DEFAULT 'upload' NOT NULL,
	`cursor` text DEFAULT '{}' NOT NULL,
	`restored` text DEFAULT '{}' NOT NULL,
	`dropped` text DEFAULT '{}' NOT NULL,
	`part_manifest` text NOT NULL,
	`parts_released` integer DEFAULT false NOT NULL,
	`wrote` integer DEFAULT false NOT NULL,
	`bytes` integer NOT NULL,
	`parts` integer NOT NULL,
	`failure` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "restores_values_check" CHECK("state" in ('uploading', 'running', 'paused', 'cancelling', 'cancel-failed', 'failed', 'done', 'cancelled')),
	CONSTRAINT "restores_wrote_check" CHECK("wrote" in (0, 1)),
	CONSTRAINT "restores_failure_check" CHECK(("failure" is not null) = ("state" = 'failed')),
	CONSTRAINT "restores_phase_check" CHECK("state" = 'cancelled' or ("phase" = 'undoing') = ("state" in ('cancelling', 'cancel-failed')))
) STRICT;
--> statement-breakpoint
CREATE TABLE `scheduled_runs` (
	`task` text PRIMARY KEY,
	`last_run_at` integer NOT NULL
) STRICT;
--> statement-breakpoint
CREATE TABLE `search_parts` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`item_id` integer NOT NULL,
	`kind` text NOT NULL,
	`body` text NOT NULL,
	`highlight_id` integer,
	`folded` text NOT NULL,
	CONSTRAINT `fk_search_parts_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_search_parts_highlight_id_highlights_id_fk` FOREIGN KEY (`highlight_id`) REFERENCES `highlights`(`id`)
) STRICT;
--> statement-breakpoint
CREATE TABLE `sessions` (
	`digest` text PRIMARY KEY,
	`expires_at` integer NOT NULL
) STRICT;
--> statement-breakpoint
CREATE TABLE `settings` (
	`id` integer PRIMARY KEY,
	`provider` text NOT NULL,
	`model` text,
	`effort` text,
	`cli_choice` text,
	CONSTRAINT "settings_is_one_row" CHECK("id" = 1),
	CONSTRAINT "settings_provider_check" CHECK("provider" in ('claude-code', 'codex', 'grok-bot')),
	CONSTRAINT "settings_cli_columns" CHECK("provider" not in ('claude-code', 'codex') or ("cli_choice" is not null and "cli_choice" in ('recommended', 'cli-defaults', 'custom') and (("cli_choice" = 'custom' and ("model" is not null or "effort" is not null)) or ("cli_choice" <> 'custom' and "model" is null and "effort" is null)))),
	CONSTRAINT "settings_bot_columns" CHECK("provider" not in ('grok-bot') or ("model" is null and "effort" is null and "cli_choice" is null)),
	CONSTRAINT "settings_no_empty_text" CHECK(("model" is null or "model" <> '') and ("effort" is null or "effort" <> ''))
) STRICT;
--> statement-breakpoint
CREATE TABLE `spent_passkey_challenges` (
	`digest` text PRIMARY KEY,
	`ends_at` integer NOT NULL
) STRICT;
--> statement-breakpoint
CREATE TABLE `spent_reset_codes` (
	`digest` text PRIMARY KEY
) STRICT;
--> statement-breakpoint
CREATE TABLE `supplied_digests` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`item_id` integer NOT NULL,
	`title` text NOT NULL,
	`topic` text NOT NULL,
	`tags` text NOT NULL,
	`key_points` text NOT NULL,
	`kept_comments` text NOT NULL,
	CONSTRAINT `fk_supplied_digests_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE CASCADE,
	CONSTRAINT "supplied_digests_lists_check" CHECK(case when json_valid("tags") then json_type("tags") = 'array' else 0 end and case when json_valid("key_points") then json_type("key_points") = 'array' else 0 end and case when json_valid("kept_comments") then json_type("kept_comments") = 'array' else 0 end)
) STRICT;
--> statement-breakpoint
CREATE TABLE `tags` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`key` text NOT NULL UNIQUE,
	`name` text NOT NULL
) STRICT;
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
	`by_author` integer NOT NULL,
	`kept` integer NOT NULL,
	CONSTRAINT `thread_comments_pk` PRIMARY KEY(`item_id`, `generation`, `position`),
	CONSTRAINT `fk_thread_comments_item_id_source_items_id_source_fk` FOREIGN KEY (`item_id`,`source`) REFERENCES `items`(`id`,`source`) ON DELETE CASCADE,
	CONSTRAINT "thread_comments_kept_check" CHECK("kept" in (0, 1)),
	CONSTRAINT "thread_comments_by_author_check" CHECK("by_author" in (0, 1)),
	CONSTRAINT "thread_comments_eligible_check" CHECK("eligible" in (0, 1)),
	CONSTRAINT "thread_comments_kind_check" CHECK("kind" in ('comment', 'more')),
	CONSTRAINT "thread_comments_source_check" CHECK("source" in ('x'))
) STRICT;
--> statement-breakpoint
CREATE TABLE `threads` (
	`item_id` integer NOT NULL,
	`source` text NOT NULL,
	`generation` integer NOT NULL,
	`reported` integer,
	CONSTRAINT `threads_pk` PRIMARY KEY(`item_id`, `generation`),
	CONSTRAINT `fk_threads_item_id_source_items_id_source_fk` FOREIGN KEY (`item_id`,`source`) REFERENCES `items`(`id`,`source`) ON DELETE CASCADE,
	CONSTRAINT "threads_source_check" CHECK("source" = 'x')
) STRICT;
--> statement-breakpoint
CREATE TABLE `threadsift_bot` (
	`id` integer PRIMARY KEY,
	`auto_install` integer DEFAULT true NOT NULL,
	`version` text,
	`skill_version` text,
	`refused` text,
	`reported_at` integer,
	`token_id` integer,
	CONSTRAINT `fk_threadsift_bot_token_id_agent_tokens_id_fk` FOREIGN KEY (`token_id`) REFERENCES `agent_tokens`(`id`) ON DELETE SET NULL,
	CONSTRAINT "threadsift_bot_auto_install_check" CHECK("auto_install" in (0, 1)),
	CONSTRAINT "threadsift_bot_is_one_row" CHECK("id" = 1),
	CONSTRAINT "threadsift_bot_reported" CHECK(("version" is null) = ("skill_version" is null) and ("version" is null) = ("reported_at" is null) and ("version" is not null or "refused" is null))
) STRICT;
--> statement-breakpoint
CREATE TABLE `tidied_items` (
	`tidying_id` integer NOT NULL,
	`item_id` integer NOT NULL,
	`digest_id` integer,
	`title` text,
	`topic_id` integer,
	`tag_ids` text NOT NULL,
	CONSTRAINT `tidied_items_pk` PRIMARY KEY(`tidying_id`, `item_id`),
	CONSTRAINT `fk_tidied_items_tidying_id_tidyings_id_fk` FOREIGN KEY (`tidying_id`) REFERENCES `tidyings`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_tidied_items_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_tidied_items_topic_id_topics_id_fk` FOREIGN KEY (`topic_id`) REFERENCES `topics`(`id`),
	CONSTRAINT "tidied_items_tag_ids_check" CHECK(case when json_valid("tag_ids") then json_type("tag_ids") = 'array' else 0 end)
) STRICT;
--> statement-breakpoint
CREATE TABLE `tidyings` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`at` integer NOT NULL,
	`caller` text,
	`steps` text NOT NULL,
	`undone_at` integer,
	CONSTRAINT "tidyings_steps_check" CHECK(case when json_valid("steps") then json_type("steps") = 'object' else 0 end)
) STRICT;
--> statement-breakpoint
CREATE TABLE `topics` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`key` text NOT NULL UNIQUE,
	`name` text NOT NULL
) STRICT;
--> statement-breakpoint
CREATE TABLE `waiting_links` (
	`normalized_url` text PRIMARY KEY,
	`typed_url` text NOT NULL,
	`state` text NOT NULL,
	`day_started_at` integer,
	`last_tried_at` integer,
	`next_try_at` integer,
	`claim` text,
	`added_by_token` integer,
	`leads_to` text,
	CONSTRAINT "waiting_links_state_check" CHECK("state" in ('unopened', 'unreached', 'no-host', 'not-found', 'refused') and ("next_try_at" is null or "state" in ('unopened', 'unreached')))
) STRICT;
--> statement-breakpoint
CREATE TABLE `x_api_answers` (
	`job_id` integer NOT NULL,
	`position` integer NOT NULL,
	`request` text NOT NULL,
	`answer` text,
	CONSTRAINT `x_api_answers_pk` PRIMARY KEY(`job_id`, `position`),
	CONSTRAINT `fk_x_api_answers_job_id_jobs_id_fk` FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON DELETE CASCADE
) STRICT;
--> statement-breakpoint
CREATE TABLE `x_api_item_spend` (
	`item_id` integer NOT NULL,
	`day` text NOT NULL,
	`micros` integer NOT NULL,
	CONSTRAINT `x_api_item_spend_pk` PRIMARY KEY(`item_id`, `day`),
	CONSTRAINT `fk_x_api_item_spend_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE CASCADE,
	CONSTRAINT "x_api_item_spend_micros" CHECK("micros" >= 0)
) STRICT;
--> statement-breakpoint
CREATE TABLE `x_api_settings` (
	`id` integer PRIMARY KEY,
	`sealed_token` text,
	`item_limit_micros` integer DEFAULT 1000000 NOT NULL,
	`day_limit_micros` integer DEFAULT 3000000 NOT NULL,
	`check_limit_micros` integer DEFAULT 5000000 NOT NULL,
	CONSTRAINT "x_api_settings_is_one_row" CHECK("id" = 1),
	CONSTRAINT "x_api_settings_limits" CHECK("item_limit_micros" > 0 and "day_limit_micros" >= "item_limit_micros")
) STRICT;
--> statement-breakpoint
CREATE TABLE `x_api_spend` (
	`day` text PRIMARY KEY,
	`micros` integer DEFAULT 0 NOT NULL,
	`posts` integer DEFAULT 0 NOT NULL,
	`users` integer DEFAULT 0 NOT NULL,
	`check_micros` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "x_api_spend_counts" CHECK("micros" >= 0 and "posts" >= 0 and "users" >= 0)
) STRICT;
--> statement-breakpoint
CREATE TABLE `x_authors` (
	`item_id` integer NOT NULL,
	`handle` text NOT NULL,
	`display_name` text,
	`picture_media_id` integer,
	CONSTRAINT `x_authors_pk` PRIMARY KEY(`item_id`, `handle`),
	CONSTRAINT `fk_x_authors_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_x_authors_picture_media_id_media_id_fk` FOREIGN KEY (`picture_media_id`) REFERENCES `media`(`id`) ON DELETE SET NULL
) STRICT;
--> statement-breakpoint
CREATE TABLE `x_checks` (
	`id` integer PRIMARY KEY,
	`trigger` text NOT NULL,
	`run` text NOT NULL,
	`state` text NOT NULL,
	`job_id` text,
	`job_name` text,
	`started_at` integer NOT NULL,
	`touched_at` integer NOT NULL,
	`ended_at` integer,
	`slice` text NOT NULL,
	`bound` text,
	`ids` integer NOT NULL,
	`looked` integer NOT NULL,
	`removed` integer NOT NULL,
	`refreshed` integer NOT NULL,
	`cursor` text,
	`downloaded_at` integer,
	`attempts` integer NOT NULL,
	`reserved_micros` integer NOT NULL,
	`reserved_day` text,
	`balance_micros` integer,
	`reason` text,
	CONSTRAINT "x_checks_trigger_check" CHECK("trigger" in ('schedule', 'manual')),
	CONSTRAINT "x_checks_id" CHECK("id" in (1, 2)),
	CONSTRAINT "x_checks_trigger" CHECK(("trigger" = 'manual') = ("id" = 2)),
	CONSTRAINT "x_checks_job_name" CHECK(("trigger" = 'schedule') = ("job_name" is not null)),
	CONSTRAINT "x_checks_state" CHECK("state" in ('claimed', 'running', 'done', 'failed')),
	CONSTRAINT "x_checks_slice" CHECK("slice" in ('all', 'old', 'recent') and ("slice" = 'all') = ("bound" is null)),
	CONSTRAINT "x_checks_reason" CHECK("reason" is null or "reason" in ('over-limit', 'timed-out', 'job-failed', 'job-conflict', 'upload-refused', 'upload-expired', 'download-expired', 'download-failed', 'result-unreadable', 'secret-missing', 'not-configured', 'api-key-rejected', 'api-not-enrolled', 'api-ip-blocked', 'api-out-of-credits', 'api-rate-limited', 'api-refused', 'api-unreachable', 'api-answer-refused')),
	CONSTRAINT "x_checks_claimed" CHECK("state" <> 'claimed' or ("trigger" = 'schedule' and "job_id" is null and "ended_at" is null)),
	CONSTRAINT "x_checks_running" CHECK("state" <> 'running' or ("ended_at" is null and ("trigger" = 'manual') = ("job_id" is null))),
	CONSTRAINT "x_checks_ended" CHECK(("state" in ('done', 'failed')) = ("ended_at" is not null)),
	CONSTRAINT "x_checks_failed" CHECK(("state" = 'failed') = ("reason" is not null)),
	CONSTRAINT "x_checks_manual" CHECK("trigger" = 'schedule' or ("job_id" is null and "slice" = 'all' and "reserved_micros" = 0)),
	CONSTRAINT "x_checks_trigger_columns" CHECK(("trigger" = 'manual' or "cursor" is null) and ("trigger" = 'schedule' or "downloaded_at" is null)),
	CONSTRAINT "x_checks_counts" CHECK("ids" >= 0 and "looked" >= 0 and "removed" >= 0 and "refreshed" >= 0 and "attempts" >= 0 and "reserved_micros" >= 0),
	CONSTRAINT "x_checks_reservation" CHECK("reserved_micros" = 0 or "reserved_day" is not null)
) STRICT;
--> statement-breakpoint
CREATE TABLE `x_posts` (
	`item_id` integer NOT NULL,
	`id` text NOT NULL,
	`role` text NOT NULL,
	`position` integer NOT NULL,
	`author` text NOT NULL,
	`posted_at` integer,
	`start` integer NOT NULL,
	`length` integer NOT NULL,
	CONSTRAINT `x_posts_pk` PRIMARY KEY(`item_id`, `id`),
	CONSTRAINT `fk_x_posts_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE CASCADE,
	CONSTRAINT "x_posts_role_check" CHECK("role" in ('post', 'quoted', 'follow-up')),
	CONSTRAINT "x_posts_span" CHECK("start" >= 0 and "length" >= 0)
) STRICT;
--> statement-breakpoint
CREATE TABLE `x_settings` (
	`id` integer PRIMARY KEY,
	`reader` text NOT NULL,
	CONSTRAINT "x_settings_is_one_row" CHECK("id" = 1),
	CONSTRAINT "x_settings_reader" CHECK("reader" in ('auto', 'grok-bot', 'x-api'))
) STRICT;
--> statement-breakpoint
CREATE TABLE `x_verifications` (
	`item_id` integer PRIMARY KEY,
	`revision` integer NOT NULL,
	`thread` text NOT NULL,
	`digest` text,
	`judged` text NOT NULL,
	CONSTRAINT `fk_x_verifications_item_id_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON DELETE CASCADE,
	CONSTRAINT "x_verifications_judged_check" CHECK(json_valid("judged"))
) STRICT;
--> statement-breakpoint
CREATE INDEX `ai_tasks_item` ON `ai_tasks` (`item_id`);--> statement-breakpoint
CREATE INDEX `ai_tasks_job` ON `ai_tasks` (`job_id`);--> statement-breakpoint
CREATE INDEX `ai_tasks_kind` ON `ai_tasks` (`kind`,`id`);--> statement-breakpoint
CREATE INDEX `ai_tasks_executor_state` ON `ai_tasks` (`executor`,`state`);--> statement-breakpoint
CREATE UNIQUE INDEX `digests_item` ON `digests` (`item_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `exports_one_live` ON `exports` ("copy_url" is null) WHERE "exports"."state" in ('running', 'ready');--> statement-breakpoint
CREATE INDEX `exports_state` ON `exports` (`state`);--> statement-breakpoint
CREATE INDEX `highlights_item` ON `highlights` (`item_id`);--> statement-breakpoint
CREATE INDEX `highlights_created_at` ON `highlights` (`created_at`);--> statement-breakpoint
CREATE INDEX `item_aliases_item` ON `item_aliases` (`item_id`);--> statement-breakpoint
CREATE INDEX `item_file_objects_copies` ON `item_file_objects` (`key`,`restore_id`);--> statement-breakpoint
CREATE INDEX `item_file_objects_run` ON `item_file_objects` (`restore_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `item_file_objects_current` ON `item_file_objects` (`restore_id`,`key`) WHERE "item_file_objects"."published" = 1;--> statement-breakpoint
CREATE UNIQUE INDEX `item_tags_item_tag` ON `item_tags` (`item_id`,`tag_id`);--> statement-breakpoint
CREATE INDEX `item_tags_tag` ON `item_tags` (`tag_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `items_id_source` ON `items` (`id`,`source`);--> statement-breakpoint
CREATE INDEX `items_opened_saved_at_id` ON `items` (`opened`,`saved_at`,`id`);--> statement-breakpoint
CREATE INDEX `items_saved_at_id` ON `items` (`saved_at`,`id`);--> statement-breakpoint
CREATE INDEX `items_posted_at_id` ON `items` (`posted_at`,`id`);--> statement-breakpoint
CREATE INDEX `items_topic` ON `items` (`topic_id`);--> statement-breakpoint
CREATE INDEX `items_post_text_key` ON `items` (`post_text_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `jobs_one_open_per_item_kind` ON `jobs` (`item_id`,`kind`) WHERE "jobs"."state" <> 'done' and "jobs"."item_id" is not null;--> statement-breakpoint
CREATE INDEX `jobs_by_item` ON `jobs` (`item_id`,`kind`);--> statement-breakpoint
CREATE INDEX `jobs_state_next_attempt` ON `jobs` (`state`,`next_attempt_at`);--> statement-breakpoint
CREATE INDEX `library_changes_table_seq` ON `library_changes` (`table_name`,`seq`);--> statement-breakpoint
CREATE UNIQUE INDEX `media_item_source` ON `media` (`item_id`,`source_url`);--> statement-breakpoint
CREATE UNIQUE INDEX `media_file_key` ON `media` (`file_key`);--> statement-breakpoint
CREATE INDEX `notes_updated_at` ON `notes` (`updated_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `related_items_position` ON `related_items` (`item_id`,`position`);--> statement-breakpoint
CREATE INDEX `related_items_related` ON `related_items` (`related_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `restores_one_open` ON `restores` (1) WHERE "restores"."state" in ('uploading', 'running', 'paused', 'cancelling', 'cancel-failed');--> statement-breakpoint
CREATE INDEX `search_parts_item` ON `search_parts` (`item_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `search_parts_highlight` ON `search_parts` (`highlight_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `supplied_digests_item` ON `supplied_digests` (`item_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `thread_comments_id` ON `thread_comments` (`item_id`,`generation`,`id`);--> statement-breakpoint
CREATE INDEX `tidied_items_item` ON `tidied_items` (`item_id`);--> statement-breakpoint
CREATE INDEX `waiting_links_next_try` ON `waiting_links` (`next_try_at`);--> statement-breakpoint
CREATE INDEX `x_authors_picture` ON `x_authors` (`picture_media_id`);
--> statement-breakpoint
CREATE VIRTUAL TABLE `search_words` USING fts5(
	folded,
	content = 'search_parts',
	content_rowid = 'id',
	tokenize = 'unicode61 remove_diacritics 2 categories ''L* N* Co M*'''
);
--> statement-breakpoint
CREATE VIRTUAL TABLE `search_vocab` USING fts5vocab(search_words, 'row');
--> statement-breakpoint
INSERT INTO "ai_settings_revision" ("id","revision","language") VALUES (1,1,'en');
--> statement-breakpoint
INSERT INTO "database_identity" ("id","value") VALUES (1,lower(hex(randomblob(16))));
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
CREATE TRIGGER `item_revisions_items_update` AFTER UPDATE OF `id`, `source`, `kind`, `normalized_url`, `original_url`, `saved_at`, `title`, `author`, `community`, `post_text`, `post_text_key`, `posted_at`, `fetched_at`, `topic_id`, `generation`, `digest_marker`, `reason`, `fetch_result`, `x_note`, `added_by_token` ON `items` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`id`, NEW.`id`);
END;
--> statement-breakpoint
CREATE TRIGGER `item_revisions_items_linked` AFTER UPDATE OF `title`, `source`, `generation` ON `items` WHEN OLD.`title` IS NOT NEW.`title` OR OLD.`source` IS NOT NEW.`source` OR OLD.`generation` IS NOT NEW.`generation` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (SELECT `item_id` FROM `related_items` WHERE `related_id` IN (NEW.`id`));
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
CREATE TRIGGER `library_changes_digests_insert` AFTER INSERT ON `digests` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digests', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_digests_update` AFTER UPDATE ON `digests` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digests', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digests', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`) WHERE OLD.`item_id` IS NOT NEW.`item_id`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_digests_delete` AFTER DELETE ON `digests` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digests', json_array(OLD.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`);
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
CREATE TRIGGER restores_insert_guard
BEFORE INSERT ON restores
WHEN NEW.state <> 'uploading' OR NEW.phase <> 'upload' OR NEW.part_manifest <> '{}'
  OR NEW.parts_released <> 0 OR NEW.wrote <> 0
BEGIN
  SELECT RAISE(ABORT, 'A Restore starts as an empty upload');
END;
--> statement-breakpoint
CREATE TRIGGER restores_update_guard
BEFORE UPDATE ON restores
WHEN (OLD.state <> NEW.state AND OLD.state || ' to ' || NEW.state NOT IN (
    'uploading to running', 'uploading to failed', 'uploading to cancelled',
    'running to paused', 'running to done', 'running to failed', 'running to cancelling', 'running to cancelled',
    'paused to running', 'paused to cancelling', 'paused to cancelled',
    'failed to cancelling', 'failed to cancelled',
    'cancelling to cancel-failed', 'cancelling to cancelled',
    'cancel-failed to cancelling', 'cancel-failed to cancelled'))
  OR (OLD.state = 'uploading' AND NEW.state = 'uploading' AND NEW.part_manifest = OLD.part_manifest)
  OR ((OLD.state <> 'uploading' OR NEW.state <> 'uploading') AND NEW.part_manifest <> OLD.part_manifest)
  OR NEW.phase NOT IN ('upload', 'check', 'tables', 'files', 'search', 'highlights', 'finish', 'undoing')
  OR (OLD.state = 'uploading' AND NEW.phase <> iif(NEW.state = 'running', 'check', 'upload'))
  OR (OLD.phase <> 'upload' AND NEW.phase = 'upload')
  OR NEW.parts_released NOT IN (0, 1) OR NEW.parts_released < OLD.parts_released
  OR (NEW.state IN ('uploading', 'running') AND NEW.parts_released = 1)
  OR (OLD.state = 'uploading' AND NEW.state = 'failed' AND NEW.parts_released = 0)
BEGIN
  SELECT RAISE(ABORT, 'A Restore cannot change this way');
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
CREATE TRIGGER `search_parts_write_once` BEFORE UPDATE OF `body`, `folded` ON `search_parts` BEGIN
	SELECT RAISE(ABORT, 'search_parts: a body and its folded text never change');
END;
--> statement-breakpoint
CREATE TRIGGER `search_parts_words_insert` AFTER INSERT ON `search_parts` BEGIN
	INSERT INTO `search_words`(rowid, `folded`) VALUES (new.id, new.`folded`);
END;
--> statement-breakpoint
CREATE TRIGGER `search_parts_words_delete` AFTER DELETE ON `search_parts` BEGIN
	INSERT INTO `search_words`(`search_words`, rowid, `folded`) VALUES ('delete', old.id, old.`folded`);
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
CREATE TRIGGER `library_changes_waiting_links_insert` AFTER INSERT ON `waiting_links` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'waiting_links', json_array(NEW.`normalized_url`);
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_waiting_links_update` AFTER UPDATE ON `waiting_links` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'waiting_links', json_array(NEW.`normalized_url`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'waiting_links', json_array(OLD.`normalized_url`) WHERE OLD.`normalized_url` IS NOT NEW.`normalized_url`;
END;
--> statement-breakpoint
CREATE TRIGGER `library_changes_waiting_links_delete` AFTER DELETE ON `waiting_links` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'waiting_links', json_array(OLD.`normalized_url`);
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
CREATE TRIGGER `x_api_answers_of_a_closed_job` AFTER UPDATE OF `state` ON `jobs` WHEN NEW.`state` = 'done' BEGIN
	DELETE FROM `x_api_answers` WHERE `job_id` = NEW.`id`;
END;