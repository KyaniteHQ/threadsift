import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { items } from "./item-tables.ts";
import { listed } from "./schema-checks.ts";

const AI_TASK_PURPOSES = ["work", "verify", "release-wake"] as const;

export const aiTasks = sqliteTable(
  "ai_tasks",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    kind: text("kind").notNull(),
    inputs: text("inputs").notNull(),
    inputRevision: integer("input_revision").notNull(),
    executor: text("executor").notNull(),
    provider: text("provider"),
    model: text("model"),
    attempts: integer("attempts").notNull(),
    deadline: integer("deadline").notNull(),
    state: text("state", { enum: ["running", "reported", "done", "failed"] }).notNull(),
    result: text("result"),
    refusal: text("refusal"),
    status: integer("status"),
    itemId: integer("item_id").references(() => items.id, { onDelete: "cascade" }),
    callbackHash: text("callback_hash"),
    jobId: integer("job_id"),
    context: text("context"),
    sentAt: integer("sent_at"),
    answeredAt: integer("answered_at"),
    answerRefusals: integer("answer_refusals").notNull().default(0),
    purpose: text("purpose", { enum: AI_TASK_PURPOSES }).notNull().default("work"),
    release: integer("release"),
  },
  (table) => [
    index("ai_tasks_item").on(table.itemId),
    index("ai_tasks_job").on(table.jobId),
    index("ai_tasks_executor_state").on(table.executor, table.state),
    check(
      "ai_tasks_purpose_check",
      sql`${table.purpose} in (${listed(AI_TASK_PURPOSES)}) and (${table.purpose} = 'release-wake') = (${table.release} is not null)`,
    ),
  ],
);
