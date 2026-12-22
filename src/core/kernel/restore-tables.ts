import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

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
    partManifest: text("part_manifest"),
    partsReleased: integer("parts_released", { mode: "boolean" }).notNull().default(false),
    generationFiles: integer("generation_files", { mode: "boolean" }).notNull().default(false),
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

export const itemFileObjects = sqliteTable(
  "item_file_objects",
  {
    id: text("id").primaryKey(),
    restoreId: integer("restore_id")
      .notNull()
      .references(() => restoreRuns.id),
    key: text("key").notNull(),
    published: integer("published", { mode: "boolean" }).notNull().default(false),
    absent: integer("absent", { mode: "boolean" }).notNull(),
  },
  (table) => [
    check(
      "item_file_objects_id",
      sql`length(${table.id}) = 32 and ${table.id} not glob '*[^0-9a-f]*'`,
    ),
    check("item_file_objects_key", sql`${table.key} glob 'items/[1-9]*/?*'`),
    check("item_file_objects_published", sql`${table.published} in (0, 1)`),
    check("item_file_objects_absent", sql`${table.absent} in (0, 1)`),
    index("item_file_objects_copies").on(table.key, table.restoreId),
    index("item_file_objects_run").on(table.restoreId),
    uniqueIndex("item_file_objects_current")
      .on(table.restoreId, table.key)
      .where(sql`${table.published} = 1`),
  ],
);
