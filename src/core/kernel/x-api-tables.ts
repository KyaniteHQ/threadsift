import { sql } from "drizzle-orm";
import { check, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

import {
  X_API_CHECK_LIMIT_MICROS,
  X_API_DAY_LIMIT_MICROS,
  X_API_ITEM_LIMIT_MICROS,
  X_CHECK_FAILURES,
  X_CHECK_TRIGGERS,
} from "../contract/x-api-contract.ts";
import { items } from "./item-tables.ts";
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
    xPosts: integer("x_posts"),
    checkMicros: integer("check_micros").notNull().default(0),
  },
  (table) => [
    check(
      "x_api_spend_counts",
      sql`${table.micros} >= 0 and ${table.posts} >= 0 and ${table.users} >= 0`,
    ),
  ],
);

export const xApiItemSpend = sqliteTable(
  "x_api_item_spend",
  {
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    micros: integer("micros").notNull().default(0),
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
    state: text("state", { enum: ["running", "done", "failed"] }).notNull(),
    trigger: text("trigger", { enum: X_CHECK_TRIGGERS }).notNull(),
    jobId: text("job_id"),
    startedAt: integer("started_at").notNull(),
    endedAt: integer("ended_at"),
    ids: integer("ids").notNull().default(0),
    removed: integer("removed").notNull().default(0),
    refreshed: integer("refreshed").notNull().default(0),
    reason: text("reason", { enum: X_CHECK_FAILURES }),
  },
  (table) => [
    check("x_checks_id", sql`${table.id} in (1, 2)`),
    check("x_checks_trigger", sql`(${table.trigger} = 'manual') = (${table.id} = 2)`),
    check("x_checks_state", sql`${table.state} in ('running', 'done', 'failed')`),
    check(
      "x_checks_reason",
      sql`${table.reason} is null or ${table.reason} in (${listed(X_CHECK_FAILURES)})`,
    ),
    check(
      "x_checks_running",
      sql`(${table.state} = 'running') = (${table.jobId} is not null and ${table.endedAt} is null)`,
    ),
    check("x_checks_failed", sql`(${table.state} = 'failed') = (${table.reason} is not null)`),
  ],
);
