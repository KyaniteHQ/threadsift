ALTER TABLE `items` ADD `resurfaced_on` integer;--> statement-breakpoint
CREATE INDEX `items_resurfaced_on` ON `items` (`resurfaced_on`,`saved_at`,`id`) WHERE "items"."resurfaced_on" is not null;