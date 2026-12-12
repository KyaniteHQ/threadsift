ALTER TABLE `items` ADD `read_to_end` integer DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE `items` SET `read_to_end` = 1 WHERE `reading_progress` = 100;
