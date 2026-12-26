import assert from "node:assert/strict";

import { describe, it } from "vitest";
import { z } from "zod";

import { bindingRunner } from "../src/targets/worker/ai-binding.ts";
import { workerAdapters } from "../src/targets/worker/ports.ts";

const unused = () => assert.fail("this test does not use it");

describe("the job queue of the Worker", () => {
  const sent: Array<Readonly<{ jobs: ReadonlyArray<number>; delay: number }>> = [];

  const { jobs } = workerAdapters({
    DB: { prepare: unused, batch: unused },
    FILES: { get: unused, put: unused, delete: unused, list: unused },
    ASSETS: { fetch: unused },
    JOBS: {
      sendBatch: (messages, { delaySeconds }) => {
        sent.push({ jobs: messages.map(({ body }) => body.jobId), delay: delaySeconds });

        return Promise.resolve();
      },
    },
  });

  it("delivers no job early, and none later than the queue can hold it", async () => {
    await jobs.enqueue([1], 0);
    await jobs.enqueue([2], 1);
    await jobs.enqueue([3], 1500);
    await jobs.enqueue([4], 7 * 86_400_000);

    assert.deepEqual(sent.splice(0), [
      { jobs: [1], delay: 0 },
      { jobs: [2], delay: 1 },
      { jobs: [3], delay: 2 },
      { jobs: [4], delay: 86_400 },
    ]);
  });

  it("sends at most 100 jobs in one call", async () => {
    const ids = Array.from({ length: 201 }, (_, at) => at + 1);

    await jobs.enqueue(ids, 0);

    const batches = sent.splice(0);

    assert.deepEqual(
      batches.map((batch) => batch.jobs.length),
      [100, 100, 1],
    );
    assert.deepEqual(
      batches.flatMap((batch) => batch.jobs),
      ids,
    );
  });
});

const answered = (finish_reason: string) =>
  bindingRunner({
    run: () => Promise.resolve({ response: { lines: ["One"] }, finish_reason }),
  })(
    {
      config: { kind: "binding", provider: "workers-ai", model: "model" },
      instructions: "Write lines.",
      schema: z.object({ lines: z.array(z.string()) }),
      input: "Text.",
      maxOutputTokens: 100,
    },
    AbortSignal.timeout(5000),
  );

describe("Workers AI", () => {
  it("keeps a finished answer, and refuses one that was cut off even when it still fits the schema", async () => {
    assert.deepEqual(await answered("stop"), { kind: "done", result: { lines: ["One"] } });
    assert.deepEqual(await answered("length"), {
      kind: "refused",
      reason: "cut-off",
      status: null,
    });
  });
});
