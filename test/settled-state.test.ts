import assert from "node:assert/strict";

import { it } from "vitest";

import { aiTasks } from "../src/core/schema/schema.ts";
import { Instance } from "./instance.ts";
import { unsettledIn } from "./settled-state.ts";

it("names a task that nothing will end, and is quiet once the task has ended", async (t) => {
  const instance = await Instance.start();

  t.onTestFinished(() => instance.close());

  const { db } = instance.core;

  await db.insert(aiTasks).values({
    id: 5,
    kind: "digest",
    inputs: "text",
    inputRevision: 1,
    executor: "grok-bot",
    attempts: 1,
    deadline: 1,
    jobId: 404,
    state: "running",
  });
  assert.deepEqual(unsettledIn(instance.databaseFile), [
    'an AI task is open and its job is over, so nothing will end it: [{"id":5}]',
  ]);

  await db.update(aiTasks).set({ state: "failed", refusal: "timeout" });
  assert.deepEqual(unsettledIn(instance.databaseFile), []);
});
