ALTER TABLE `thread_comments` ADD `by_author` integer DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE `thread_comments` SET `by_author` = 1 WHERE `kind` = 'comment' AND lower(`author`) = (SELECT lower(`items`.`author`) FROM `items` WHERE `items`.`id` = `thread_comments`.`item_id`);
