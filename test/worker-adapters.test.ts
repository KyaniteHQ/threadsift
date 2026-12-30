import assert from "node:assert/strict";

import { describe, it } from "vitest";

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
