import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { TRIED_AGAIN, WAITING_STATES } from "../contract/waiting-contract.ts";
import { listed } from "./schema-checks.ts";

export const waitingLinks = sqliteTable(
  "waiting_links",
  {
    normalizedUrl: text("normalized_url").primaryKey().notNull(),
    typedUrl: text("typed_url").notNull(),
    state: text("state", { enum: WAITING_STATES }).notNull(),
    dayStartedAt: integer("day_started_at"),
    lastTriedAt: integer("last_tried_at"),
    nextTryAt: integer("next_try_at"),
    claim: text("claim"),
    addedByToken: integer("added_by_token"),
    leadsTo: text("leads_to"),
  },
  (table) => [
    check(
      "waiting_links_state_check",
      sql`${table.state} in (${listed(WAITING_STATES)}) and (${table.nextTryAt} is null or ${table.state} in (${listed(TRIED_AGAIN)}))`,
    ),
    index("waiting_links_next_try").on(table.nextTryAt),
  ],
);
