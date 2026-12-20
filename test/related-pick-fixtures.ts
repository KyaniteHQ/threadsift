import assert from "node:assert/strict";

import { z } from "zod";

import type { Instance } from "./instance.ts";
import { paste, saveHeldProvider, until } from "./library-fixtures.ts";
import { seedPair } from "./related-fixtures.ts";
import { makeToken } from "./token-budget-fixtures.ts";
import { contentOf } from "./x-intake-bodies.ts";
import { insertedXItem, xAddressOf } from "./x-intake-fixtures.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { allJudged, storedForVerification, valueOf } from "./x-verify-job-fixtures.ts";
import { WITHDRAWN_DIGEST } from "./x-withdraw-fixtures.ts";

const TaskSchema = z.object({
  id: z.number(),
  inputs: z.string(),
  input_revision: z.number(),
  state: z.string(),
  refusal: z.string().nullable(),
  item_id: z.number(),
});

export function pickTasks(instance: Instance, itemId: number) {
  return instance.database.rows(
    TaskSchema,
    "select id, inputs, input_revision, state, refusal, item_id from ai_tasks where kind = 'related_pick' and item_id = ? order by id",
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

export function sentInput(inputs: string) {
  return InputSchema.parse(JSON.parse(inputs));
}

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

export async function xItemWithOpenPick({
  instance,
  statusId,
  held,
}: Readonly<{
  instance: Instance;
  statusId: string;
  held: AsyncDisposableStack;
}>): Promise<number> {
  const itemId = insertedXItem(instance, statusId);
  const value = valueOf(statusId);

  await storedForVerification(instance, itemId, statusId, value, {
    judged: allJudged(value),
    digest: JSON.stringify(WITHDRAWN_DIGEST),
  });
  await until(
    `Item ${String(itemId)} has a Digest`,
    () => instance.detail(itemId),
    ({ digestTitle }) => digestTitle !== null,
  );

  const related = await paste(instance, "related", {
    title: "Related one",
    topic: WITHDRAWN_DIGEST.topic,
  });

  seedPair(instance, itemId, related, 0, "Seeded reason");
  await saveHeldProvider({ instance, held });
  await instance.send("POST", "/api/items", {
    url: "https://example.com/related/related",
    page: { markdown: "A new text of the related Item. ".repeat(30), title: "A page" },
    digest: {
      title: "Related one, revised",
      topic: WITHDRAWN_DIGEST.topic,
      tags: [],
      summary: "A changed summary.",
      keyPoints: ["One"],
      keptComments: [],
    },
  });
  await until(
    `a pick job is open on Item ${String(itemId)}`,
    () => pickJobs(instance, itemId),
    (jobs) => jobs.some(({ state }) => state !== "done"),
  );

  return itemId;
}

export async function withdrawnThenPastedWithoutDelete(instance: Instance, statusId: string) {
  await appliedUnderLease(instance, [{ id: statusId, action: "delete" }], Date.now());

  const token = await makeToken(instance, null, "add only", ["read", "add"]);

  return instance.sendWithToken(token.value, "POST", "/api/items", {
    url: xAddressOf(statusId),
    content: contentOf(statusId),
  });
}
