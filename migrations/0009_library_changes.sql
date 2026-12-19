CREATE TABLE `library_changes` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`table_name` text NOT NULL,
	`row_key` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `library_changes_table_seq` ON `library_changes` (`table_name`,`seq`);--> statement-breakpoint
CREATE TABLE `restore_changes` (
	`table_name` text NOT NULL,
	`row_key` text NOT NULL,
	`pass` integer NOT NULL,
	PRIMARY KEY(`table_name`, `row_key`)
);
--> statement-breakpoint
ALTER TABLE `exports` ADD `changes_from` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `exports_state` ON `exports` (`state`);--> statement-breakpoint
UPDATE `exports` SET `state` = 'failed', `failure` = CASE `state` WHEN 'running' THEN 'list-changed' ELSE 'replaced' END, `updated_at` = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE `state` IN ('running', 'ready');--> statement-breakpoint
UPDATE `exports` SET `failure` = 'gave-up' WHERE `failure` = 'replacement-refused';--> statement-breakpoint
CREATE TRIGGER `library_changes_items_insert` AFTER INSERT ON `items` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'files', json_array(NEW.`post_text_key`) WHERE NEW.`post_text_key` IS NOT NULL;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_items_update` AFTER UPDATE ON `items` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'files', json_array(NEW.`post_text_key`) WHERE NEW.`post_text_key` IS NOT NULL AND OLD.`post_text_key` IS NOT NEW.`post_text_key`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_items_delete` AFTER DELETE ON `items` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_item_aliases_insert` AFTER INSERT ON `item_aliases` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_aliases', json_array(NEW.`normalized_url`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_item_aliases_update` AFTER UPDATE ON `item_aliases` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_aliases', json_array(NEW.`normalized_url`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_aliases', json_array(OLD.`normalized_url`) WHERE OLD.`normalized_url` IS NOT NEW.`normalized_url`;
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`) WHERE OLD.`item_id` IS NOT NEW.`item_id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_item_aliases_delete` AFTER DELETE ON `item_aliases` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_aliases', json_array(OLD.`normalized_url`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_github_repos_insert` AFTER INSERT ON `github_repos` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'github_repos', json_array(NEW.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_github_repos_update` AFTER UPDATE ON `github_repos` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'github_repos', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'github_repos', json_array(OLD.`item_id`) WHERE OLD.`item_id` IS NOT NEW.`item_id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_github_repos_delete` AFTER DELETE ON `github_repos` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'github_repos', json_array(OLD.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_threads_insert` AFTER INSERT ON `threads` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'threads', json_array(NEW.`item_id`, NEW.`generation`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_threads_update` AFTER UPDATE ON `threads` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'threads', json_array(NEW.`item_id`, NEW.`generation`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'threads', json_array(OLD.`item_id`, OLD.`generation`) WHERE (OLD.`item_id` IS NOT NEW.`item_id` OR OLD.`generation` IS NOT NEW.`generation`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_threads_delete` AFTER DELETE ON `threads` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'threads', json_array(OLD.`item_id`, OLD.`generation`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_thread_comments_insert` AFTER INSERT ON `thread_comments` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'thread_comments', json_array(NEW.`item_id`, NEW.`generation`, NEW.`position`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_thread_comments_update` AFTER UPDATE ON `thread_comments` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'thread_comments', json_array(NEW.`item_id`, NEW.`generation`, NEW.`position`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'thread_comments', json_array(OLD.`item_id`, OLD.`generation`, OLD.`position`) WHERE (OLD.`item_id` IS NOT NEW.`item_id` OR OLD.`generation` IS NOT NEW.`generation` OR OLD.`position` IS NOT NEW.`position`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_thread_comments_delete` AFTER DELETE ON `thread_comments` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'thread_comments', json_array(OLD.`item_id`, OLD.`generation`, OLD.`position`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_media_insert` AFTER INSERT ON `media` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'media', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'files', json_array(NEW.`file_key`) WHERE NEW.`file_key` IS NOT NULL;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_media_update` AFTER UPDATE ON `media` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'media', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'media', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`) WHERE OLD.`item_id` IS NOT NEW.`item_id`;
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'files', json_array(NEW.`file_key`) WHERE NEW.`file_key` IS NOT NULL AND OLD.`file_key` IS NOT NEW.`file_key`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_media_delete` AFTER DELETE ON `media` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'media', json_array(OLD.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_digests_insert` AFTER INSERT ON `digests` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digests', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'ai_tasks', json_array(NEW.`task_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_digests_update` AFTER UPDATE ON `digests` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digests', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digests', json_array(OLD.`item_id`) WHERE OLD.`item_id` IS NOT NEW.`item_id`;
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'ai_tasks', json_array(NEW.`task_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'ai_tasks', json_array(OLD.`task_id`) WHERE OLD.`task_id` IS NOT NEW.`task_id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_digests_delete` AFTER DELETE ON `digests` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'digests', json_array(OLD.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'ai_tasks', json_array(OLD.`task_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_item_tags_insert` AFTER INSERT ON `item_tags` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_tags', json_array(NEW.`item_id`, NEW.`tag_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_tags', json_array(`item_id`, `tag_id`) FROM `item_tags` WHERE `item_id` = NEW.`item_id` ORDER BY rowid;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_item_tags_update` AFTER UPDATE ON `item_tags` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_tags', json_array(NEW.`item_id`, NEW.`tag_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_tags', json_array(OLD.`item_id`, OLD.`tag_id`) WHERE (OLD.`item_id` IS NOT NEW.`item_id` OR OLD.`tag_id` IS NOT NEW.`tag_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_tags', json_array(`item_id`, `tag_id`) FROM `item_tags` WHERE `item_id` = NEW.`item_id` ORDER BY rowid;
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_tags', json_array(`item_id`, `tag_id`) FROM `item_tags` WHERE `item_id` = OLD.`item_id` AND OLD.`item_id` IS NOT NEW.`item_id` ORDER BY rowid;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_item_tags_delete` AFTER DELETE ON `item_tags` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_tags', json_array(OLD.`item_id`, OLD.`tag_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'item_tags', json_array(`item_id`, `tag_id`) FROM `item_tags` WHERE `item_id` = OLD.`item_id` ORDER BY rowid;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_highlights_insert` AFTER INSERT ON `highlights` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'highlights', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_highlights_update` AFTER UPDATE ON `highlights` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'highlights', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'highlights', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`) WHERE OLD.`item_id` IS NOT NEW.`item_id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_highlights_delete` AFTER DELETE ON `highlights` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'highlights', json_array(OLD.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_notes_insert` AFTER INSERT ON `notes` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'notes', json_array(NEW.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_notes_update` AFTER UPDATE ON `notes` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'notes', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'notes', json_array(OLD.`item_id`) WHERE OLD.`item_id` IS NOT NEW.`item_id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_notes_delete` AFTER DELETE ON `notes` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'notes', json_array(OLD.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_related_items_insert` AFTER INSERT ON `related_items` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'related_items', json_array(NEW.`item_id`, NEW.`related_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_related_items_update` AFTER UPDATE ON `related_items` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'related_items', json_array(NEW.`item_id`, NEW.`related_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'related_items', json_array(OLD.`item_id`, OLD.`related_id`) WHERE (OLD.`item_id` IS NOT NEW.`item_id` OR OLD.`related_id` IS NOT NEW.`related_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_related_items_delete` AFTER DELETE ON `related_items` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'related_items', json_array(OLD.`item_id`, OLD.`related_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_ai_tasks_insert` AFTER INSERT ON `ai_tasks` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'ai_tasks', json_array(NEW.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_ai_tasks_update` AFTER UPDATE ON `ai_tasks` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'ai_tasks', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'ai_tasks', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_ai_tasks_delete` AFTER DELETE ON `ai_tasks` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'ai_tasks', json_array(OLD.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_topics_insert` AFTER INSERT ON `topics` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topics', json_array(NEW.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_topics_update` AFTER UPDATE ON `topics` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topics', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topics', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_topics_delete` AFTER DELETE ON `topics` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topics', json_array(OLD.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_tags_insert` AFTER INSERT ON `tags` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'tags', json_array(NEW.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_tags_update` AFTER UPDATE ON `tags` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'tags', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'tags', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_tags_delete` AFTER DELETE ON `tags` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'tags', json_array(OLD.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_topic_pages_insert` AFTER INSERT ON `topic_pages` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_pages', json_array(NEW.`topic_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_topic_pages_update` AFTER UPDATE ON `topic_pages` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_pages', json_array(NEW.`topic_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_pages', json_array(OLD.`topic_id`) WHERE OLD.`topic_id` IS NOT NEW.`topic_id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_topic_pages_delete` AFTER DELETE ON `topic_pages` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_pages', json_array(OLD.`topic_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_topic_checks_insert` AFTER INSERT ON `topic_checks` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_checks', json_array(NEW.`topic_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_topic_checks_update` AFTER UPDATE ON `topic_checks` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_checks', json_array(NEW.`topic_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_checks', json_array(OLD.`topic_id`) WHERE OLD.`topic_id` IS NOT NEW.`topic_id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_topic_checks_delete` AFTER DELETE ON `topic_checks` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_checks', json_array(OLD.`topic_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_log_entries_insert` AFTER INSERT ON `log_entries` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'log_entries', json_array(NEW.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_log_entries_update` AFTER UPDATE ON `log_entries` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'log_entries', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'log_entries', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_log_entries_delete` AFTER DELETE ON `log_entries` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'log_entries', json_array(OLD.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_log_start_insert` AFTER INSERT ON `log_start` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'log_start', json_array(NEW.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_log_start_update` AFTER UPDATE ON `log_start` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'log_start', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'log_start', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_log_start_delete` AFTER DELETE ON `log_start` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'log_start', json_array(OLD.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_proposals_insert` AFTER INSERT ON `proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'proposals', json_array(NEW.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_proposals_update` AFTER UPDATE ON `proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'proposals', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'proposals', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_proposals_delete` AFTER DELETE ON `proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'proposals', json_array(OLD.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_tag_merge_proposals_insert` AFTER INSERT ON `tag_merge_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'tag_merge_proposals', json_array(NEW.`proposal_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_tag_merge_proposals_update` AFTER UPDATE ON `tag_merge_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'tag_merge_proposals', json_array(NEW.`proposal_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'tag_merge_proposals', json_array(OLD.`proposal_id`) WHERE OLD.`proposal_id` IS NOT NEW.`proposal_id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_tag_merge_proposals_delete` AFTER DELETE ON `tag_merge_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'tag_merge_proposals', json_array(OLD.`proposal_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_topic_merge_proposals_insert` AFTER INSERT ON `topic_merge_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_merge_proposals', json_array(NEW.`proposal_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_topic_merge_proposals_update` AFTER UPDATE ON `topic_merge_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_merge_proposals', json_array(NEW.`proposal_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_merge_proposals', json_array(OLD.`proposal_id`) WHERE OLD.`proposal_id` IS NOT NEW.`proposal_id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_topic_merge_proposals_delete` AFTER DELETE ON `topic_merge_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'topic_merge_proposals', json_array(OLD.`proposal_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_highlight_lost_proposals_insert` AFTER INSERT ON `highlight_lost_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'highlight_lost_proposals', json_array(NEW.`proposal_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_highlight_lost_proposals_update` AFTER UPDATE ON `highlight_lost_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'highlight_lost_proposals', json_array(NEW.`proposal_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'highlight_lost_proposals', json_array(OLD.`proposal_id`) WHERE OLD.`proposal_id` IS NOT NEW.`proposal_id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_highlight_lost_proposals_delete` AFTER DELETE ON `highlight_lost_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'highlight_lost_proposals', json_array(OLD.`proposal_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_overview_gap_proposals_insert` AFTER INSERT ON `overview_gap_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'overview_gap_proposals', json_array(NEW.`proposal_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_overview_gap_proposals_update` AFTER UPDATE ON `overview_gap_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'overview_gap_proposals', json_array(NEW.`proposal_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'overview_gap_proposals', json_array(OLD.`proposal_id`) WHERE OLD.`proposal_id` IS NOT NEW.`proposal_id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_overview_gap_proposals_delete` AFTER DELETE ON `overview_gap_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'overview_gap_proposals', json_array(OLD.`proposal_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_items_disagree_proposals_insert` AFTER INSERT ON `items_disagree_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items_disagree_proposals', json_array(NEW.`proposal_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_items_disagree_proposals_update` AFTER UPDATE ON `items_disagree_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items_disagree_proposals', json_array(NEW.`proposal_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items_disagree_proposals', json_array(OLD.`proposal_id`) WHERE OLD.`proposal_id` IS NOT NEW.`proposal_id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_items_disagree_proposals_delete` AFTER DELETE ON `items_disagree_proposals` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items_disagree_proposals', json_array(OLD.`proposal_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_pins_insert` AFTER INSERT ON `pins` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'pins', json_array(NEW.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_pins_update` AFTER UPDATE ON `pins` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'pins', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'pins', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_pins_delete` AFTER DELETE ON `pins` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'pins', json_array(OLD.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_imports_insert` AFTER INSERT ON `imports` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'imports', json_array(NEW.`name`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_imports_update` AFTER UPDATE ON `imports` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'imports', json_array(NEW.`name`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'imports', json_array(OLD.`name`) WHERE OLD.`name` IS NOT NEW.`name`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_imports_delete` AFTER DELETE ON `imports` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'imports', json_array(OLD.`name`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_reddit_settings_insert` AFTER INSERT ON `reddit_settings` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'reddit_settings', json_array(NEW.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_reddit_settings_update` AFTER UPDATE ON `reddit_settings` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'reddit_settings', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'reddit_settings', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_reddit_settings_delete` AFTER DELETE ON `reddit_settings` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'reddit_settings', json_array(OLD.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_catalog_version_insert` AFTER INSERT ON `catalog_version` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'catalog_version', json_array(NEW.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_catalog_version_update` AFTER UPDATE ON `catalog_version` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'catalog_version', json_array(NEW.`id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'catalog_version', json_array(OLD.`id`) WHERE OLD.`id` IS NOT NEW.`id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_catalog_version_delete` AFTER DELETE ON `catalog_version` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'catalog_version', json_array(OLD.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_pending_pages_insert` AFTER INSERT ON `pending_pages` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_pending_pages_update` AFTER UPDATE ON `pending_pages` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`);
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`) WHERE OLD.`item_id` IS NOT NEW.`item_id`;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_pending_pages_delete` AFTER DELETE ON `pending_pages` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_jobs_insert` AFTER INSERT ON `jobs` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`) WHERE NEW.`item_id` IS NOT NULL;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_jobs_update` AFTER UPDATE OF `state` ON `jobs` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') AND (OLD.`state` = 'done') IS NOT (NEW.`state` = 'done') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(NEW.`item_id`) WHERE NEW.`item_id` IS NOT NULL;
END;--> statement-breakpoint
CREATE TRIGGER `library_changes_jobs_delete` AFTER DELETE ON `jobs` WHEN EXISTS (SELECT 1 FROM `exports` WHERE `state` = 'running') BEGIN
	INSERT INTO `library_changes` (`table_name`, `row_key`) SELECT 'items', json_array(OLD.`item_id`) WHERE OLD.`item_id` IS NOT NULL;
END;
