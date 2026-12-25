import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it, vi } from "vitest";
import { z } from "zod";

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

    const itemId = await paste(instance, "failing", {
      title: "Failing",
      noDigest: true,
      unsettled: true,
    });
    const fetch = jobOf("fetch", itemId);
    const again = await until(
      "the failed job is queued again",
      () => enqueued.find(([ids, delay]) => delay > 0 && ids.includes(fetch)),
      (call) => call !== undefined,
    );
    const due = instance.database.count(
      "select next_attempt_at as n from jobs where id = ?",
      fetch,
    );

    assert.ok(Math.abs(due - Date.now() - (again?.[1] ?? 0)) < 5000);
  });
});
