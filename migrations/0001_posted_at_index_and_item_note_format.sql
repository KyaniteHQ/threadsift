ALTER TABLE `vault_settings` ADD `item_note_format` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `items_posted_at_id` ON `items` (`posted_at`,`id`);