import assert from "node:assert/strict";

import { z } from "zod";

import type { Instance } from "./instance.ts";
import { until } from "./library-fixtures.ts";
import { sentAs } from "./sent-prompts.ts";
import type { PromptRecorder } from "./sent-prompts.ts";

export { saveRecordingProvider } from "./sent-prompts.ts";
export type { PromptRecorder } from "./sent-prompts.ts";

const TaskSchema = z.object({
  id: z.number(),
  input_revision: z.number(),
  state: z.string(),
  refusal: z.string().nullable(),
  item_id: z.number(),
});

export function pickTasks(instance: Instance, itemId: number) {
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

const InputSchema = z.object({
  source: z.object({
    id: z.number(),
    title: z.string(),
    topic: z.string(),
    tags: z.array(z.string()),
    summary: z.string(),
  }),
  candidates: z.array(
    z.object({ id: z.number(), title: z.string(), topic: z.string(), summary: z.string() }),
  ),
});

export const sentPick = (provider: PromptRecorder, itemId: number) =>
  sentAs(provider, InputSchema, ({ source }) => source.id === itemId);

const JobSchema = z.object({
  id: z.number(),
  kind: z.string(),
  state: z.string(),
  attempts: z.number(),
});

export function pickJobs(instance: Instance, itemId: number) {
  return instance.database.rows(
    JobSchema,
    "select id, kind, state, attempts from jobs where kind = 'related_pick' and item_id = ? order by id",
    itemId,
  );
}
