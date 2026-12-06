CREATE TABLE `x_checks` (
	`id` integer PRIMARY KEY NOT NULL,
	`state` text NOT NULL,
	`trigger` text NOT NULL,
	`job_id` text,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	`ids` integer DEFAULT 0 NOT NULL,
	`removed` integer DEFAULT 0 NOT NULL,
	`refreshed` integer DEFAULT 0 NOT NULL,
	`reason` text,
	CONSTRAINT "x_checks_id" CHECK("x_checks"."id" in (1, 2)),
	CONSTRAINT "x_checks_trigger" CHECK(("x_checks"."trigger" = 'manual') = ("x_checks"."id" = 2)),
	CONSTRAINT "x_checks_state" CHECK("x_checks"."state" in ('running', 'done', 'failed')),
	CONSTRAINT "x_checks_reason" CHECK("x_checks"."reason" is null or "x_checks"."reason" in ('over-limit', 'timed-out', 'job-failed', 'upload-refused', 'secret-missing', 'not-configured', 'api-key-rejected', 'api-not-enrolled', 'api-ip-blocked', 'api-out-of-credits', 'api-rate-limited', 'api-refused', 'api-unreachable', 'api-answer-refused')),
	CONSTRAINT "x_checks_running" CHECK(("x_checks"."state" = 'running') = ("x_checks"."job_id" is not null and "x_checks"."ended_at" is null)),
	CONSTRAINT "x_checks_failed" CHECK(("x_checks"."state" = 'failed') = ("x_checks"."reason" is not null))
);
--> statement-breakpoint
ALTER TABLE `x_api_settings` ADD `check_limit_micros` integer DEFAULT 5000000 NOT NULL;--> statement-breakpoint
ALTER TABLE `x_api_spend` ADD `check_micros` integer DEFAULT 0 NOT NULL;