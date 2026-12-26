import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it, vi } from "vitest";
import { z } from "zod";

import { RETRY_DELAYS_MS } from "../src/core/contract/job-contract.ts";
import type { JobQueue } from "../src/core/kernel/job-queue.ts";
import { Instance } from "./instance.ts";
import { paste, until } from "./library-fixtures.ts";

const JobIdSchema = z.object({ id: z.number() });

describe("a job that ends tells the queue which jobs can run next", () => {
  let instance: Instance;
  let enqueued: ReadonlyArray<Parameters<JobQueue["enqueue"]>>;

  beforeEach(async () => {
    instance = await Instance.start();
    await instance.setUp();
    enqueued = vi.spyOn(instance.core.jobs, "enqueue").mock.calls;
  });

  afterEach(() => instance.close());

  const jobOf = (kind: string, itemId: number): number => {
    const [job] = instance.database.rows(
      JobIdSchema,
      "select id from jobs where kind = ? and item_id = ?",
      kind,
      itemId,
    );

    assert.ok(job !== undefined, `Item ${String(itemId)} has a ${kind} job`);

    return job.id;
  };

  it("names the Digest job once the page of the Item is stored", async () => {
    const itemId = await paste(instance, "queued", { title: "Queued" });

    await instance.settledItem(itemId);

    const digest = jobOf("digest", itemId);

    assert.ok(enqueued.some(([ids, delay]) => delay === 0 && ids.join(",") === String(digest)));
  });

  it("names a job that failed again, with the time until its next attempt", async () => {
    vi.spyOn(instance.core.pages, "page").mockRejectedValue(new Error("The reader stopped"));

    const { jobs } = instance.core;
    const enqueue = jobs.enqueue.bind(jobs);
    const named: Array<{ readonly delay: number; readonly at: number }> = [];

    vi.spyOn(jobs, "enqueue").mockImplementation((ids, delay) => {
      if (delay > 0) named.push({ delay, at: Date.now() });

      return enqueue(ids, delay);
    });

    const started = Date.now();
    const itemId = await paste(instance, "failing", {
      title: "Failing",
      noDigest: true,
      unsettled: true,
    });
    const fetch = jobOf("fetch", itemId);
    const again = await until(
      "the failed job is queued again",
      () => named[0],
      (call) => call !== undefined,
    );
    const due = instance.database.count(
      "select next_attempt_at as n from jobs where id = ?",
      fetch,
    );

    const [first] = RETRY_DELAYS_MS;

    assert.ok(due >= started + first && due <= again.at + first);
    assert.ok(again.delay >= due - again.at && again.delay <= first);
  });
});
