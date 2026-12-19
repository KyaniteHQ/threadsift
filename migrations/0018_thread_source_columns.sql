CREATE TABLE `__new_threads` (
	`item_id` integer NOT NULL,
	`source` text NOT NULL,
	`generation` integer NOT NULL,
	`reported` integer,
	`archived_at` integer,
	`linked_url` text,
	`post_link` text,
	`follow_ups` integer DEFAULT 0 NOT NULL,
	`follow_up_ids` text,
	`x_attribution` text,
	`x_api_read` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`item_id`, `generation`),
	FOREIGN KEY (`item_id`,`source`) REFERENCES `items`(`id`,`source`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "threads_source_check" CHECK("__new_threads"."source" in ('reddit', 'x')),
	CONSTRAINT "threads_reddit_columns" CHECK("__new_threads"."source" = 'reddit' or ("__new_threads"."linked_url" is null and "__new_threads"."post_link" is null and "__new_threads"."archived_at" is null)),
	CONSTRAINT "threads_x_columns" CHECK("__new_threads"."source" = 'x' or "__new_threads"."x_api_read" = 0)
);
--> statement-breakpoint
INSERT INTO `__new_threads`("item_id", "source", "generation", "reported", "archived_at", "linked_url", "post_link", "follow_ups", "follow_up_ids", "x_attribution", "x_api_read")
SELECT
	"item_id", "source", "generation", "reported",
	CASE WHEN "source" = 'reddit' THEN "archived_at" END,
	CASE WHEN "source" = 'reddit' THEN "linked_url" END,
	CASE WHEN "source" = 'reddit' THEN "post_link" END,
	"follow_ups", "follow_up_ids", "x_attribution",
	CASE WHEN "source" = 'x' THEN "x_api_read" ELSE 0 END
FROM `threads`;--> statement-breakpoint
DROP TABLE `threads`;--> statement-breakpoint
ALTER TABLE `__new_threads` RENAME TO `threads`;--> statement-breakpoint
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
CREATE TRIGGER `item_revisions_threads_insert` AFTER INSERT ON `threads` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (NEW.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_threads_update` AFTER UPDATE ON `threads` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`, NEW.`item_id`);
END;--> statement-breakpoint
CREATE TRIGGER `item_revisions_threads_delete` AFTER DELETE ON `threads` BEGIN
	UPDATE `item_revisions` SET `revision` = `revision` + 1 WHERE `item_id` IN (OLD.`item_id`);
END;
