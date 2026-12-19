CREATE TABLE `__new_x_checks` (
	`id` integer PRIMARY KEY NOT NULL,
	`trigger` text NOT NULL,
	`run` text NOT NULL,
	`state` text NOT NULL,
	`job_id` text,
	`job_name` text,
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
	`downloaded_at` integer,
	`attempts` integer DEFAULT 0 NOT NULL,
	`reserved_micros` integer DEFAULT 0 NOT NULL,
	`reserved_day` text,
	`balance_micros` integer,
	`reason` text,
	CONSTRAINT "x_checks_id" CHECK("__new_x_checks"."id" in (1, 2)),
	CONSTRAINT "x_checks_trigger" CHECK(("__new_x_checks"."trigger" = 'manual') = ("__new_x_checks"."id" = 2)),
	CONSTRAINT "x_checks_job_name" CHECK(("__new_x_checks"."trigger" = 'schedule') = ("__new_x_checks"."job_name" is not null)),
	CONSTRAINT "x_checks_state" CHECK("__new_x_checks"."state" in ('claimed', 'running', 'done', 'failed')),
	CONSTRAINT "x_checks_slice" CHECK("__new_x_checks"."slice" in ('all', 'old', 'recent') and ("__new_x_checks"."slice" = 'all') = ("__new_x_checks"."bound" is null)),
	CONSTRAINT "x_checks_reason" CHECK("__new_x_checks"."reason" is null or "__new_x_checks"."reason" in ('over-limit', 'timed-out', 'job-failed', 'job-conflict', 'upload-refused', 'upload-expired', 'download-expired', 'download-failed', 'result-unreadable', 'secret-missing', 'not-configured', 'api-key-rejected', 'api-not-enrolled', 'api-ip-blocked', 'api-out-of-credits', 'api-rate-limited', 'api-refused', 'api-unreachable', 'api-answer-refused')),
	CONSTRAINT "x_checks_claimed" CHECK("__new_x_checks"."state" <> 'claimed' or ("__new_x_checks"."trigger" = 'schedule' and "__new_x_checks"."job_id" is null and "__new_x_checks"."ended_at" is null)),
	CONSTRAINT "x_checks_running" CHECK("__new_x_checks"."state" <> 'running' or ("__new_x_checks"."ended_at" is null and ("__new_x_checks"."trigger" = 'manual') = ("__new_x_checks"."job_id" is null))),
	CONSTRAINT "x_checks_ended" CHECK(("__new_x_checks"."state" in ('done', 'failed')) = ("__new_x_checks"."ended_at" is not null)),
	CONSTRAINT "x_checks_failed" CHECK(("__new_x_checks"."state" = 'failed') = ("__new_x_checks"."reason" is not null)),
	CONSTRAINT "x_checks_manual" CHECK("__new_x_checks"."trigger" = 'schedule' or ("__new_x_checks"."job_id" is null and "__new_x_checks"."slice" = 'all' and "__new_x_checks"."reserved_micros" = 0)),
	CONSTRAINT "x_checks_trigger_columns" CHECK(("__new_x_checks"."trigger" = 'manual' or "__new_x_checks"."cursor" is null) and ("__new_x_checks"."trigger" = 'schedule' or "__new_x_checks"."downloaded_at" is null)),
	CONSTRAINT "x_checks_counts" CHECK("__new_x_checks"."ids" >= 0 and "__new_x_checks"."looked" >= 0 and "__new_x_checks"."removed" >= 0 and "__new_x_checks"."refreshed" >= 0 and "__new_x_checks"."attempts" >= 0 and "__new_x_checks"."reserved_micros" >= 0),
	CONSTRAINT "x_checks_reservation" CHECK("__new_x_checks"."reserved_micros" = 0 or "__new_x_checks"."reserved_day" is not null)
);
--> statement-breakpoint
INSERT INTO `__new_x_checks`("id", "trigger", "run", "state", "job_id", "job_name", "started_at", "touched_at", "ended_at", "slice", "bound", "ids", "looked", "removed", "refreshed", "cursor", "downloaded_at", "attempts", "reserved_micros", "reserved_day", "balance_micros", "reason")
SELECT
	"id", "trigger", "run", "state", "job_id", "job_name", "started_at", "touched_at", "ended_at", "slice", "bound", "ids", "looked", "removed", "refreshed",
	CASE WHEN "trigger" = 'manual' THEN "cursor" END,
	CASE WHEN "trigger" = 'schedule' THEN cast("cursor" AS integer) END,
	"attempts", "reserved_micros", "reserved_day", "balance_micros", "reason"
FROM `x_checks`;--> statement-breakpoint
DROP TABLE `x_checks`;--> statement-breakpoint
ALTER TABLE `__new_x_checks` RENAME TO `x_checks`;
