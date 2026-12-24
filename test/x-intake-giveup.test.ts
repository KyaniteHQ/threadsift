import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { runJob } from "../src/core/compose/jobs.ts";
import { MAX_ATTEMPTS } from "../src/core/contract/job-contract.ts";
import { botInstance } from "./bot-task-fixtures.ts";
import { taskRow } from "./bot-task-rows.ts";
import type { Instance } from "./instance.ts";
import { requeued } from "./job-fixtures.ts";
import { sentIntake } from "./x-intake-fixtures.ts";

describe("an X link task that the bot did not answer ends with its fetch job", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await botInstance();
  });

  afterAll(() => instance.close());

  it("fails the running task as a timeout when the fetch job gives up, and ends the Item as gave-up", async () => {
    const task = await sentIntake(instance);

    requeued(instance, task.job.id, MAX_ATTEMPTS);
    await runJob(instance.core, task.job.id);

    const row = taskRow(instance, task.id);

    assert.deepEqual([row.state, row.refusal], ["failed", "timeout"]);

    const detail = await instance.detail(task.itemId);

    assert.deepEqual([detail.status, detail.reason], ["failed", "gave-up"]);
  });
});
