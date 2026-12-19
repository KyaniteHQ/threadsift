CREATE TABLE `pending_pages` (
	`item_id` integer PRIMARY KEY NOT NULL,
	`address` text NOT NULL,
	`page` text NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `jobs` ADD `single_call` text constraint jobs_single_call_check check (single_call is null or (single_call in ('unspent', 'spent') and kind = 'related_pick'));--> statement-breakpoint
UPDATE `jobs` SET `single_call` = CASE `page` WHEN 'single-model-call' THEN 'unspent' ELSE 'spent' END WHERE `kind` = 'related_pick' AND `page` IN ('single-model-call', 'single-model-call-used');--> statement-breakpoint
INSERT INTO `pending_pages` (`item_id`, `address`, `page`) SELECT `item_id`, `address`, `page` FROM `jobs` WHERE `kind` = 'fetch' AND `page` IS NOT NULL AND `id` = (SELECT max(newer.`id`) FROM `jobs` AS newer WHERE newer.`item_id` = `jobs`.`item_id` AND newer.`kind` = 'fetch' AND newer.`page` IS NOT NULL);--> statement-breakpoint
ALTER TABLE `jobs` DROP COLUMN `page`;