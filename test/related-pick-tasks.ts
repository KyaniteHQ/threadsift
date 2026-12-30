import assert from "node:assert/strict";

import { z } from "zod";

import { queuedJob } from "./bot-task-fixtures.ts";
import type { Instance } from "./instance.ts";
import { until } from "./library-fixtures.ts";

const TaskSchema = z.object({
  id: z.number(),
  input_revision: z.number(),
  state: z.string(),
  refusal: z.string().nullable(),
  item_id: z.number(),
});

function pickTasks(instance: Instance, itemId: number) {
  return instance.database.rows(
    TaskSchema,
    "select id, input_revision, state, refusal, item_id from ai_tasks where kind = 'related_pick' and item_id = ? order by id",
    itemId,
  );
}

export async function firstPickTask(instance: Instance, itemId: number) {
  const [task] = await until(
    `the Related pick task of Item ${String(itemId)} has settled`,
    () => pickTasks(instance, itemId),
    (tasks) => tasks.some(({ state }) => state !== "running"),
  );

  assert.ok(task !== undefined);

  return task;
}

const JobSchema = z.object({
  id: z.number(),
  kind: z.string(),
  state: z.string(),
  attempts: z.number(),
});

export function openPick(instance: Instance, itemId: number): void {
  queuedJob(instance, { kind: "related_pick", itemId });
  instance.core.jobs.wake();
}

export function pickJobs(instance: Instance, itemId: number) {
  return instance.database.rows(
    JobSchema,
    "select id, kind, state, attempts from jobs where kind = 'related_pick' and item_id = ? order by id",
    itemId,
  );
}
