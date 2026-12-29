DROP INDEX `exports_one_live`;--> statement-breakpoint
ALTER TABLE `exports` ADD `copy_url` text;--> statement-breakpoint
ALTER TABLE `exports` ADD `copy_layout` text;--> statement-breakpoint
ALTER TABLE `exports` ADD `copy_state` text constraint exports_copy_check check ((copy_url is null) = (copy_state is null) and (copy_layout is null) = (copy_state is null) and (copy_state is null or copy_state in ('open', 'good', 'removing', 'removed')));--> statement-breakpoint
CREATE UNIQUE INDEX `exports_one_live` ON `exports` ("copy_url" is null) WHERE "exports"."state" in ('running', 'ready');