CREATE TABLE `item_revisions` (
	`item_id` integer PRIMARY KEY NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `item_revisions` (`item_id`) SELECT `id` FROM `items`;--> statement-breakpoint
CREATE TRIGGER `item_revisions_items_insert` AFTER INSERT ON `items` BEGIN
	INSERT INTO `item_revisions` (`item_id`) VALUES (NEW.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_items_update` AFTER UPDATE OF `id`, `source`, `kind`, `normalized_url`, `original_url`, `saved_at`, `title`, `author`, `community`, `article_words`, `post_text`, `post_text_key`, `posted_at`, `fetched_at`, `topic_id`, `generation`, `digest_marker`, `reason`, `fetch_result`, `x_note`, `added_by_token` ON `items` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`id`, NEW.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_items_linked` AFTER UPDATE OF `title`, `source`, `generation` ON `items` WHEN OLD.`title` IS NOT NEW.`title` OR OLD.`source` IS NOT NEW.`source` OR OLD.`generation` IS NOT NEW.`generation` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (SELECT `item_id` FROM `related_items` WHERE `related_id` IN (NEW.`id`));
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_highlights_insert` AFTER INSERT ON `highlights` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (NEW.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_highlights_update` AFTER UPDATE ON `highlights` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`, NEW.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_highlights_delete` AFTER DELETE ON `highlights` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_notes_insert` AFTER INSERT ON `notes` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (NEW.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_notes_update` AFTER UPDATE ON `notes` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`, NEW.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_notes_delete` AFTER DELETE ON `notes` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_digests_insert` AFTER INSERT ON `digests` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (NEW.`item_id`);
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (SELECT `item_id` FROM `related_items` WHERE `related_id` IN (NEW.`item_id`));
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_digests_update` AFTER UPDATE ON `digests` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`, NEW.`item_id`);
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (SELECT `item_id` FROM `related_items` WHERE `related_id` IN (OLD.`item_id`, NEW.`item_id`));
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_digests_delete` AFTER DELETE ON `digests` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`);
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (SELECT `item_id` FROM `related_items` WHERE `related_id` IN (OLD.`item_id`));
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_item_tags_insert` AFTER INSERT ON `item_tags` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (NEW.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_item_tags_update` AFTER UPDATE ON `item_tags` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`, NEW.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_item_tags_delete` AFTER DELETE ON `item_tags` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_related_items_insert` AFTER INSERT ON `related_items` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (NEW.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_related_items_update` AFTER UPDATE ON `related_items` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`, NEW.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_related_items_delete` AFTER DELETE ON `related_items` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_threads_insert` AFTER INSERT ON `threads` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (NEW.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_threads_update` AFTER UPDATE ON `threads` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`, NEW.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_threads_delete` AFTER DELETE ON `threads` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_thread_comments_delete` AFTER DELETE ON `thread_comments` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_media_insert` AFTER INSERT ON `media` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (NEW.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_media_update` AFTER UPDATE ON `media` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`, NEW.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_media_delete` AFTER DELETE ON `media` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_github_repos_insert` AFTER INSERT ON `github_repos` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (NEW.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_github_repos_update` AFTER UPDATE ON `github_repos` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`, NEW.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_github_repos_delete` AFTER DELETE ON `github_repos` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`);
END;