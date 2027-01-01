import { sql } from "drizzle-orm";
import { check, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

import {
  X_API_CHECK_LIMIT_MICROS,
  X_API_DAY_LIMIT_MICROS,
  X_API_ITEM_LIMIT_MICROS,
  X_CHECK_FAILURES,
  X_CHECK_ROW_STATES,
  X_CHECK_SLICES,
  X_CHECK_TRIGGERS,
} from "../contract/x-api-contract.ts";
import { items } from "./item-tables.ts";
import { jobs } from "./job-tables.ts";
import { listed } from "./schema-checks.ts";

export const xApiSettings = sqliteTable(
  "x_api_settings",
  {
    id: integer("id").primaryKey(),
    sealedToken: text("sealed_token"),
    itemLimitMicros: integer("item_limit_micros").notNull().default(X_API_ITEM_LIMIT_MICROS),
    dayLimitMicros: integer("day_limit_micros").notNull().default(X_API_DAY_LIMIT_MICROS),
    checkLimitMicros: integer("check_limit_micros").notNull().default(X_API_CHECK_LIMIT_MICROS),
  },
  (table) => [
    check("x_api_settings_is_one_row", sql`${table.id} = 1`),
    check(
      "x_api_settings_limits",
      sql`${table.itemLimitMicros} > 0 and ${table.dayLimitMicros} >= ${table.itemLimitMicros}`,
    ),
  ],
);

export const xApiSpend = sqliteTable(
  "x_api_spend",
  {
    day: text("day").primaryKey(),
    micros: integer("micros").notNull().default(0),
    posts: integer("posts").notNull().default(0),
    users: integer("users").notNull().default(0),
    checkMicros: integer("check_micros").notNull().default(0),
  },
  (table) => [
    check(
      "x_api_spend_counts",
      sql`${table.micros} >= 0 and ${table.posts} >= 0 and ${table.users} >= 0`,
    ),
  ],
);

export const xApiAnswers = sqliteTable(
  "x_api_answers",
  {
    jobId: integer("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    request: text("request").notNull(),
    answer: text("answer"),
  },
  (table) => [primaryKey({ columns: [table.jobId, table.position] })],
);

export const xApiItemSpend = sqliteTable(
  "x_api_item_spend",
  {
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    micros: integer("micros").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.itemId, table.day] }),
    check("x_api_item_spend_micros", sql`${table.micros} >= 0`),
  ],
);

export const xChecks = sqliteTable(
  "x_checks",
  {
    id: integer("id").primaryKey(),
    trigger: text("trigger", { enum: X_CHECK_TRIGGERS }).notNull(),
    run: text("run").notNull(),
    state: text("state", { enum: X_CHECK_ROW_STATES }).notNull(),
    jobId: text("job_id"),
    jobName: text("job_name"),
    startedAt: integer("started_at").notNull(),
    touchedAt: integer("touched_at").notNull(),
    endedAt: integer("ended_at"),
    slice: text("slice", { enum: X_CHECK_SLICES }).notNull(),
    bound: text("bound"),
    ids: integer("ids").notNull(),
    looked: integer("looked").notNull(),
    removed: integer("removed").notNull(),
    refreshed: integer("refreshed").notNull(),
    cursor: text("cursor"),
    downloadedAt: integer("downloaded_at"),
    attempts: integer("attempts").notNull(),
    reservedMicros: integer("reserved_micros").notNull(),
    reservedDay: text("reserved_day"),
    balanceMicros: integer("balance_micros"),
    reason: text("reason", { enum: X_CHECK_FAILURES }),
  },
  (table) => [
    check("x_checks_trigger_check", sql`${table.trigger} in (${listed(X_CHECK_TRIGGERS)})`),
    check("x_checks_id", sql`${table.id} in (1, 2)`),
    check("x_checks_trigger", sql`(${table.trigger} = 'manual') = (${table.id} = 2)`),
    check(
      "x_checks_job_name",
      sql`(${table.trigger} = 'schedule') = (${table.jobName} is not null)`,
    ),
    check("x_checks_state", sql`${table.state} in (${listed(X_CHECK_ROW_STATES)})`),
    check(
      "x_checks_slice",
      sql`${table.slice} in (${listed(X_CHECK_SLICES)}) and (${table.slice} = 'all') = (${table.bound} is null)`,
    ),
    check(
      "x_checks_reason",
      sql`${table.reason} is null or ${table.reason} in (${listed(X_CHECK_FAILURES)})`,
    ),
    check(
      "x_checks_claimed",
      sql`${table.state} <> 'claimed' or (${table.trigger} = 'schedule' and ${table.jobId} is null and ${table.endedAt} is null)`,
    ),
    check(
      "x_checks_running",
      sql`${table.state} <> 'running' or (${table.endedAt} is null and (${table.trigger} = 'manual') = (${table.jobId} is null))`,
    ),
    check(
      "x_checks_ended",
      sql`(${table.state} in ('done', 'failed')) = (${table.endedAt} is not null)`,
    ),
    check("x_checks_failed", sql`(${table.state} = 'failed') = (${table.reason} is not null)`),
    check(
      "x_checks_manual",
      sql`${table.trigger} = 'schedule' or (${table.jobId} is null and ${table.slice} = 'all' and ${table.reservedMicros} = 0)`,
    ),
    check(
      "x_checks_trigger_columns",
      sql`(${table.trigger} = 'manual' or ${table.cursor} is null) and (${table.trigger} = 'schedule' or ${table.downloadedAt} is null)`,
    ),
    check(
      "x_checks_counts",
      sql`${table.ids} >= 0 and ${table.looked} >= 0 and ${table.removed} >= 0 and ${table.refreshed} >= 0 and ${table.attempts} >= 0 and ${table.reservedMicros} >= 0`,
    ),
    check(
      "x_checks_reservation",
      sql`${table.reservedMicros} = 0 or ${table.reservedDay} is not null`,
    ),
  ],
);
