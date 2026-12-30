import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { ownerOf, startBotTask } from "../src/features/ai/core/bot-task-start.ts";
import { botInstance } from "./bot-task-fixtures.ts";
import { taskRow } from "./bot-task-rows.ts";
import type { Instance } from "./instance.ts";
import { jobRow } from "./job-fixtures.ts";
import { answerOf, suppliedContent } from "./x-intake-bodies.ts";
import { intakeTo, preparedIntake, sentIntake, xAddressOf } from "./x-intake-fixtures.ts";
import { PUBLISHED_TABLES, itemRow, stored } from "./x-intake-rows.ts";

describe("an answer the task no longer takes publishes nothing, and an unavailable post closes the task with no thread", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await botInstance();
  });

  afterAll(() => instance.close());

  it("keeps content that was supplied after the task was sent", async () => {
    const task = await sentIntake(instance);

    const supplied = await instance.send("POST", "/api/v1/items", {
      url: xAddressOf(task.statusId),
      content: suppliedContent(task.statusId),
    });

    assert.equal(supplied.status, 200, supplied.body);

    const unchanged = stored(instance, PUBLISHED_TABLES);
    const answer = await intakeTo(instance, task, answerOf(task.statusId));

    assert.equal(answer.status, 409);
    assert.equal(taskRow(instance, task.id).refusal, "stale");
    assert.equal(stored(instance, PUBLISHED_TABLES), unchanged);
    assert.equal((await instance.detail(task.itemId)).comments.received, 1);
  });

  it("asks nothing about an Item that was replaced after the question was written", async () => {
    const { itemId, job, start } = await preparedIntake(instance);

    instance.database.exec("update items set generation = generation + 1 where id = ?", itemId);

    const started = await startBotTask(instance.core, ownerOf(job), start);

    assert.equal(started.kind, "lease-lost");
  });

  it("settles the Item Link-only with the fetch result status when the bot says the post cannot be read", async () => {
    const task = await sentIntake(instance);
    const answer = await intakeTo(instance, task, { unavailable: true });
    const item = itemRow(instance, task.itemId);
    const row = taskRow(instance, task.id);

    assert.equal(answer.status, 204);
    assert.deepEqual(
      [item.reason, item.fetch_result, row.state, jobRow(instance, task.job.id).state],
      [null, "status", "done", "done"],
    );
    assert.equal((await intakeTo(instance, task, { unavailable: true })).status, 409);
  });
});
