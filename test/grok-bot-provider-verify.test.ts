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
  startedWait,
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

  it("tells an answer with the wrong shape, an error the bot reported and a send that got no answer apart", async (t) => {
    const refused = await sentVerifyTask(instance);
    const { verdict: waiting } = await startedWait(t, instance, refused);

    assert.equal((await answered(instance, refused, { result: { title: 1 } })).status, 400);
    pastDeadline(instance, refused.id);
    assert.deepEqual(await waiting, { kind: "rejected-answer" });

    const failing = await sentVerifyTask(instance);
    const { verdict: failed } = await startedWait(t, instance, failing);

    assert.equal((await answered(instance, failing, { error: "no quota" })).status, 204);
    assert.deepEqual(await failed, { kind: "refused", reason: "bot-error", status: null });

    const unsent = await sentVerifyTask(instance);

    instance.database.exec(
      "update ai_tasks set state = 'failed', refusal = 'timeout', sent_at = null where id = ?",
      unsent.id,
    );

    const { verdict: silent } = await startedWait(t, instance, unsent);

    assert.deepEqual(await silent, { kind: "send-timeout" });
  });

  it("through the route refuses with bot-busy and starts no task when the bot has no free place", async () => {
    occupyBot(instance, GROK_BOT_IN_FLIGHT);

    const known = taskRows(instance).length;
    const answer = await instance.send("POST", VERIFY_PATH);

    assert.equal(answer.status, 200);
    assert.deepEqual(VerifyResultSchema.parse(JSON.parse(answer.body)), {
      kind: "refused",
      reason: "bot-busy",
      status: null,
    });
    assert.equal(taskRows(instance).length, known);
  });
});
