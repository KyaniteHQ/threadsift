import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import {
  check,
  customType,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import {
  INTAKE_JOB_KINDS,
  JOB_KINDS,
  JOB_STATES,
  JOB_SUBJECT,
  SINGLE_CALLS,
  WAIT_REASONS,
  jobKindsAbout,
} from "../contract/job-contract.ts";
import type { JobKind, JobState, JobSubject } from "../contract/job-contract.ts";
import { topics } from "./catalog-tables.ts";
import { exportRuns } from "./export-tables.ts";
import { items } from "./item-tables.ts";
import { restoreRuns } from "./restore-tables.ts";
import { caseOf, listed, literal, subjectsForKind } from "./schema-checks.ts";

export const JOB_DONE = "done" satisfies JobState;

const RELATED_PICK = "related_pick" satisfies JobKind;

const DIGEST = "digest" satisfies JobKind;

const attemptSuppliedColumn = customType<{ data: number; driverData: number }>({
  dataType: () =>
    `integer constraint jobs_attempt_supplied_check check (attempt_supplied is null or kind = '${DIGEST}')`,
});

const SUBJECT_COLUMNS = {
  item: ["itemId"],
  topic: ["topicId"],
  library: [],
  export: ["exportId"],
  restore: ["restoreId"],
} as const satisfies Readonly<Record<JobSubject, ReadonlyArray<string>>>;

export function jobIs(state: JobState): SQL {
  return sql`${jobs.state} = ${literal(state)}`;
}

export function jobOpen(column: SQLWrapper = jobs.state): SQL {
  return sql`${column} <> ${literal(JOB_DONE)}`;
}

export const jobs = sqliteTable(
  "jobs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    kind: text("kind", { enum: JOB_KINDS }).notNull(),
    itemId: integer("item_id").references(() => items.id, { onDelete: "cascade" }),
    topicId: integer("topic_id").references(() => topics.id, { onDelete: "cascade" }),
    exportId: integer("export_id").references(() => exportRuns.id, { onDelete: "cascade" }),
    restoreId: integer("restore_id").references(() => restoreRuns.id, { onDelete: "cascade" }),
    address: text("address"),
    state: text("state", { enum: JOB_STATES }).notNull(),
    attempts: integer("attempts").notNull().default(0),
    staleRequeues: integer("stale_requeues").notNull().default(0),
    attemptGeneration: integer("attempt_generation"),
    attemptSupplied: attemptSuppliedColumn("attempt_supplied"),
    nextAttemptAt: integer("next_attempt_at").notNull(),
    claimExpires: integer("claim_expires"),
    waitReason: text("wait_reason", { enum: WAIT_REASONS }),
    singleCall: text("single_call", { enum: SINGLE_CALLS }),
  },
  (table) => [
    check(
      "jobs_values_check",
      sql`${table.kind} in (${listed(JOB_KINDS)}) and ${table.state} in (${listed(JOB_STATES)})`,
    ),
    check(
      "jobs_subject_check",
      subjectsForKind(
        caseOf(table.kind, JOB_SUBJECT),
        {
          itemId: table.itemId,
          topicId: table.topicId,
          exportId: table.exportId,
          restoreId: table.restoreId,
        },
        SUBJECT_COLUMNS,
      ),
    ),
    check(
      "jobs_address_check",
      sql`(${table.address} is not null) = (${table.kind} in (${listed(INTAKE_JOB_KINDS)}))`,
    ),
    check(
      "jobs_single_call_check",
      sql`${table.singleCall} is null or (${table.singleCall} in (${listed(SINGLE_CALLS)}) and ${table.kind} = ${literal(RELATED_PICK)})`,
    ),
    uniqueIndex("jobs_one_open_per_item_kind")
      .on(table.itemId, table.kind)
      .where(sql`${jobOpen(table.state)} and ${table.itemId} is not null`),
    uniqueIndex("jobs_one_open_overview_per_topic")
      .on(table.topicId)
      .where(sql`${jobOpen(table.state)} and ${table.topicId} is not null`),
    uniqueIndex("jobs_one_open_library_run")
      .on(table.kind)
      .where(
        sql`${jobOpen(table.state)} and ${table.kind} in (${listed(jobKindsAbout("library"))})`,
      ),
    index("jobs_by_item").on(table.itemId, table.kind),
    index("jobs_state_next_attempt").on(table.state, table.nextAttemptAt),
  ],
);

export const scheduledRuns = sqliteTable("scheduled_runs", {
  task: text("task").primaryKey(),
  lastRunAt: integer("last_run_at").notNull(),
});

export const fileCleaning = sqliteTable(
  "file_cleaning",
  {
    id: integer("id").primaryKey(),
    cursor: text("cursor"),
    objectCursor: text("object_cursor"),
    mappingCursor: text("mapping_cursor"),
  },
  (table) => [check("file_cleaning_is_one_row", sql`${table.id} = 1`)],
);

export type JobRow = typeof jobs.$inferSelect;

export type JobClaim = Readonly<
  Pick<JobRow, "id" | "attempts" | "attemptGeneration" | "attemptSupplied">
>;
