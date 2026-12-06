CREATE TABLE `x_checks` (
	`id` integer PRIMARY KEY NOT NULL,
	`trigger` text NOT NULL,
	`run` text NOT NULL,
	`state` text NOT NULL,
	`job_id` text,
	`started_at` integer NOT NULL,
	`touched_at` integer NOT NULL,
	`ended_at` integer,
	`slice` text DEFAULT 'all' NOT NULL,
	`bound` text,
	`ids` integer DEFAULT 0 NOT NULL,
	`looked` integer DEFAULT 0 NOT NULL,
	`removed` integer DEFAULT 0 NOT NULL,
	`refreshed` integer DEFAULT 0 NOT NULL,
	`cursor` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`reserved_micros` integer DEFAULT 0 NOT NULL,
	`reserved_day` text,
	`balance_micros` integer,
	`reason` text,
	CONSTRAINT "x_checks_id" CHECK("x_checks"."id" in (1, 2)),
	CONSTRAINT "x_checks_trigger" CHECK(("x_checks"."trigger" = 'manual') = ("x_checks"."id" = 2)),
	CONSTRAINT "x_checks_state" CHECK("x_checks"."state" in ('claimed', 'running', 'done', 'failed')),
	CONSTRAINT "x_checks_slice" CHECK("x_checks"."slice" in ('all', 'old', 'recent') and ("x_checks"."slice" = 'all') = ("x_checks"."bound" is null)),
	CONSTRAINT "x_checks_reason" CHECK("x_checks"."reason" is null or "x_checks"."reason" in ('over-limit', 'timed-out', 'job-failed', 'job-conflict', 'upload-refused', 'upload-expired', 'download-expired', 'download-failed', 'result-unreadable', 'secret-missing', 'not-configured', 'api-key-rejected', 'api-not-enrolled', 'api-ip-blocked', 'api-out-of-credits', 'api-rate-limited', 'api-refused', 'api-unreachable', 'api-answer-refused')),
	CONSTRAINT "x_checks_claimed" CHECK("x_checks"."state" <> 'claimed' or ("x_checks"."trigger" = 'schedule' and "x_checks"."job_id" is null and "x_checks"."ended_at" is null)),
	CONSTRAINT "x_checks_running" CHECK("x_checks"."state" <> 'running' or ("x_checks"."ended_at" is null and ("x_checks"."trigger" = 'manual') = ("x_checks"."job_id" is null))),
	CONSTRAINT "x_checks_ended" CHECK(("x_checks"."state" in ('done', 'failed')) = ("x_checks"."ended_at" is not null)),
	CONSTRAINT "x_checks_failed" CHECK(("x_checks"."state" = 'failed') = ("x_checks"."reason" is not null)),
	CONSTRAINT "x_checks_manual" CHECK("x_checks"."trigger" = 'schedule' or ("x_checks"."job_id" is null and "x_checks"."slice" = 'all' and "x_checks"."reserved_micros" = 0)),
	CONSTRAINT "x_checks_counts" CHECK("x_checks"."ids" >= 0 and "x_checks"."looked" >= 0 and "x_checks"."removed" >= 0 and "x_checks"."refreshed" >= 0 and "x_checks"."attempts" >= 0 and "x_checks"."reserved_micros" >= 0),
	CONSTRAINT "x_checks_reservation" CHECK("x_checks"."reserved_micros" = 0 or "x_checks"."reserved_day" is not null)
);
--> statement-breakpoint
ALTER TABLE `threads` ADD `follow_up_ids` text;--> statement-breakpoint
ALTER TABLE `x_api_settings` ADD `check_limit_micros` integer DEFAULT 5000000 NOT NULL;--> statement-breakpoint
ALTER TABLE `x_api_spend` ADD `check_micros` integer DEFAULT 0 NOT NULL;