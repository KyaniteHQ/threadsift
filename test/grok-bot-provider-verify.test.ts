import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { VerifyResultSchema } from "../src/core/contract/ai-settings-contract.ts";
import {
  botInstance,
  pastDeadline,
  GROK_BOT_IN_FLIGHT,
  chooseGrokBot,
} from "./bot-task-fixtures.ts";
import { answered } from "./bot-task-http.ts";
import { taskRow, taskRows } from "./bot-task-rows.ts";
import {
  VERIFY_PATH,
  occupyBot,
  VERIFY_ANSWER,
  sentVerifyTask,
  verifyingTask,
} from "./grok-bot-provider-fixtures.ts";
import type { Instance } from "./instance.ts";

describe("Verify with Grok Bot waits for the answer the bot posts and reads the task row", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await botInstance();

    assert.equal((await chooseGrokBot(instance)).status, 200);
  });

  afterAll(() => instance.close());

  it("returns the Digest and completes the task when the bot answers while Verify waits", async (t) => {
    const task = await sentVerifyTask(instance);
    const { result } = await verifyingTask(t, instance, task);

    assert.equal((await answered(instance, task, { result: VERIFY_ANSWER })).status, 204);

    const verified = await result;

    assert.equal(verified.kind, "done");
    assert.equal(verified.kind === "done" ? verified.digest.title : null, VERIFY_ANSWER.title);
    assert.equal(taskRow(instance, task.id).state, "done");
    assert.equal(taskRow(instance, task.id).job_id, null);
  });

  it("returns the timeout when no answer comes before the deadline, and a late answer is 409", async (t) => {
    const task = await sentVerifyTask(instance);
    const { result } = await verifyingTask(t, instance, task);

    pastDeadline(instance, task.id);

    assert.deepEqual(await result, { kind: "refused", reason: "timeout", status: null });
    assert.deepEqual(
      [taskRow(instance, task.id).state, taskRow(instance, task.id).refusal],
      ["failed", "timeout"],
    );
    assert.equal((await answered(instance, task, { result: VERIFY_ANSWER })).status, 409);
  });

  it("through the route refuses with bot-busy and starts no task when the bot has no free place", async () => {
    occupyBot(instance, GROK_BOT_IN_FLIGHT);

    const known = taskRows(instance).length;
    const answer = await instance.send("POST", VERIFY_PATH);

    assert.deepEqual(VerifyResultSchema.parse(JSON.parse(answer.body)), {
      kind: "refused",
      reason: "bot-busy",
      status: null,
    });
    assert.equal(taskRows(instance).length, known);
  });
});
