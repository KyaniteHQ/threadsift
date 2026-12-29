import { sql } from "drizzle-orm";
import {
  check,
  customType,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { COPY_STATES } from "../contract/daily-copy-contract.ts";
import { EXPORT_FAILURES, EXPORT_STATES } from "../contract/export-contract.ts";
import { listed } from "./schema-checks.ts";

type CopyState = (typeof COPY_STATES)[number];

const NO_COPY = "(copy_state is null)";

const copyStateColumn = customType<{ data: CopyState; driverData: string }>({
  dataType: () =>
    `text constraint exports_copy_check check ((copy_url is null) = ${NO_COPY} and (copy_layout is null) = ${NO_COPY} and (copy_state is null or copy_state in (${COPY_STATES.map((state) => `'${state}'`).join(", ")})))`,
});

export const exportRuns = sqliteTable(
  "exports",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    state: text("state", { enum: EXPORT_STATES }).notNull(),
    createdAt: integer("created_at").notNull(),
    finishedAt: integer("finished_at"),
    stream: text("stream").notNull().default(""),
    cursor: integer("cursor").notNull().default(0),
    entries: integer("entries").notNull().default(0),
    dataBytes: integer("data_bytes").notNull().default(0),
    dirBytes: integer("dir_bytes").notNull().default(0),
    tailBytes: integer("tail_bytes").notNull().default(0),
    parts: integer("parts").notNull().default(0),
    tally: text("tally").notNull(),
    failure: text("failure", { enum: EXPORT_FAILURES }),
    updatedAt: integer("updated_at").notNull(),
    changesFrom: integer("changes_from").notNull(),
    copyUrl: text("copy_url"),
    copyLayout: text("copy_layout"),
    copyState: copyStateColumn("copy_state"),
  },
  (table) => [
    check("exports_values_check", sql`${table.state} in (${listed(EXPORT_STATES)})`),
    uniqueIndex("exports_one_live")
      .on(sql`${table.copyUrl} is null`)
      .where(sql`${table.state} in ('running', 'ready')`),
    index("exports_state").on(table.state),
  ],
);

export type ExportRow = typeof exportRuns.$inferSelect;
