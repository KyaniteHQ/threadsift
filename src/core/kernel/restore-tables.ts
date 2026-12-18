import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

import { RESTORE_PHASES, RESTORE_REFUSALS } from "../contract/restore-contract.ts";
import { listed } from "./schema-checks.ts";

const RESTORE_STATES = [
  "uploading",
  "running",
  "paused",
  "cancelling",
  "cancel-failed",
  "failed",
  "done",
  "cancelled",
] as const;

type RestoreState = (typeof RESTORE_STATES)[number];

const OPEN_RESTORE_STATES = [
  "uploading",
  "running",
  "paused",
  "cancelling",
  "cancel-failed",
] as const satisfies ReadonlyArray<RestoreState>;

export const HOLDING_RESTORE_STATES = [
  "running",
  "paused",
  "cancelling",
  "cancel-failed",
] as const satisfies ReadonlyArray<RestoreState>;

export const restoreRuns = sqliteTable(
  "restores",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    state: text("state", { enum: RESTORE_STATES }).notNull(),
    phase: text("phase", { enum: RESTORE_PHASES }).notNull().default("upload"),
    cursor: text("cursor").notNull().default("{}"),
    restored: text("restored").notNull().default("{}"),
    dropped: text("dropped").notNull().default("{}"),
    wrote: integer("wrote", { mode: "boolean" }).notNull().default(false),
    bytes: integer("bytes").notNull(),
    parts: integer("parts").notNull(),
    partBytes: integer("part_bytes").notNull(),
    failure: text("failure", { enum: RESTORE_REFUSALS }),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    finishedAt: integer("finished_at"),
  },
  (table) => [
    check("restores_values_check", sql`${table.state} in (${listed(RESTORE_STATES)})`),
    check("restores_wrote_check", sql`${table.wrote} in (0, 1)`),
    check(
      "restores_failure_check",
      sql`(${table.failure} is not null) = (${table.state} = 'failed')`,
    ),
    check(
      "restores_finished_check",
      sql`(${table.finishedAt} is not null) = (${table.state} in ('done', 'cancelled'))`,
    ),
    check(
      "restores_phase_check",
      sql`${table.state} = 'cancelled' or (${table.phase} = 'undoing') = (${table.state} in ('cancelling', 'cancel-failed'))`,
    ),
    uniqueIndex("restores_one_open")
      .on(sql`1`)
      .where(sql`${table.state} in (${listed(OPEN_RESTORE_STATES)})`),
  ],
);

export type RestoreRow = typeof restoreRuns.$inferSelect;
