CREATE TABLE `x_check_lookups` (
	`post_id` text PRIMARY KEY NOT NULL,
	`root` integer NOT NULL,
	`state` text DEFAULT 'pending' NOT NULL,
	CONSTRAINT "x_check_lookups_state" CHECK("x_check_lookups"."state" in ('pending', 'absent', 'done'))
);
--> statement-breakpoint
ALTER TABLE `x_checks` ADD `completed_job` text;