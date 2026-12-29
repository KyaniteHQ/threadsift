import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { listed } from "./schema-checks.ts";

const REDDIT_ACCOUNT_STATES = ["connected", "expired"] as const;

export const redditAccount = sqliteTable(
  "reddit_account",
  {
    id: integer("id").primaryKey(),
    sealedSession: text("sealed_session").notNull(),
    state: text("state", { enum: REDDIT_ACCOUNT_STATES }).notNull(),
    stateAt: integer("state_at").notNull(),
    limitedUntil: integer("limited_until"),
    busyUntil: integer("busy_until"),
    busyJob: integer("busy_job"),
    busyAttempt: integer("busy_attempt"),
    queueHead: integer("queue_head"),
    lastRequestAt: integer("last_request_at"),
    refusedThreads: text("refused_threads").notNull(),
    refusalsClearedAt: integer("refusals_cleared_at"),
    windowRemaining: integer("window_remaining"),
    windowResetsAt: integer("window_resets_at"),
  },
  (table) => [
    check("reddit_account_is_one_row", sql`${table.id} = 1`),
    check("reddit_account_state", sql`${table.state} in (${listed(REDDIT_ACCOUNT_STATES)})`),
  ],
);
