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
  WAIT_REASONS,
  jobKindsAbout,
} from "../contract/job-contract.ts";
import type { JobKind, JobState, JobSubject } from "../contract/job-contract.ts";
import { exportRuns } from "./export-tables.ts";
import { items } from "./item-tables.ts";
import { restoreRuns } from "./restore-tables.ts";
import { listed, literal } from "./schema-checks.ts";

export const CLAIMS_BEFORE_THE_FIRST = 2;

export const JOB_DONE = "done" satisfies JobState;

const DIGEST = "digest" satisfies JobKind;

const attemptSuppliedColumn = customType<{ data: number; driverData: number }>({
  dataType: () =>
    `integer constraint jobs_attempt_supplied_check check (attempt_supplied is null or kind = '${DIGEST}')`,
});

function subjectSet(column: Readonly<SQLWrapper>, kind: Readonly<SQLWrapper>, about: JobSubject) {
  return sql`(${column} is not null) = (${kind} in (${listed(jobKindsAbout(about))}))`;
}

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
    exportId: integer("export_id").references(() => exportRuns.id, { onDelete: "cascade" }),
    restoreId: integer("restore_id").references(() => restoreRuns.id, { onDelete: "cascade" }),
    address: text("address"),
    state: text("state", { enum: JOB_STATES }).notNull(),
    attempts: integer("attempts").notNull(),
    staleRequeues: integer("stale_requeues").notNull(),
    attemptGeneration: integer("attempt_generation"),
    attemptSupplied: attemptSuppliedColumn("attempt_supplied"),
    nextAttemptAt: integer("next_attempt_at").notNull(),
    claimExpires: integer("claim_expires"),
    waitReason: text("wait_reason", { enum: WAIT_REASONS }),
    claims: integer("claims").notNull().default(CLAIMS_BEFORE_THE_FIRST),
  },
  (table) => [
    check(
      "jobs_values_check",
      sql`${table.kind} in (${listed(JOB_KINDS)}) and ${table.state} in (${listed(JOB_STATES)})`,
    ),
    check(
      "jobs_subject_check",
      sql`${subjectSet(table.itemId, table.kind, "item")} and ${subjectSet(table.exportId, table.kind, "export")} and ${subjectSet(table.restoreId, table.kind, "restore")}`,
    ),
    check(
      "jobs_address_check",
      sql`(${table.address} is not null) = (${table.kind} in (${listed(INTAKE_JOB_KINDS)}))`,
    ),
    uniqueIndex("jobs_one_open_per_item_kind")
      .on(table.itemId, table.kind)
      .where(sql`${jobOpen(table.state)} and ${table.itemId} is not null`),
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

export type JobClaim = Readonly<Pick<JobRow, "id" | "claims">>;

export function claimedBefore({ claims }: JobClaim): boolean {
  return claims > CLAIMS_BEFORE_THE_FIRST + 1;
}
