import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { DAY_MS, WEEK_MS } from "../src/core/contract/time-units.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { paste, saveProvider } from "./library-fixtures.ts";
import {
  jobsOf,
  claims,
  moveClaimBack,
  nextSweep,
  releaseClaim,
  holdClaim,
} from "./weekly-claim-fixtures.ts";

async function seedLibrary(instance: Instance): Promise<number> {
  await paste(instance, "a", { title: "A", topic: "Game", tags: ["machine learning", "ml"] });
  await paste(instance, "b", { title: "B", topic: "Games", tags: ["machine-learning"] });
  const newest = await paste(instance, "c", { title: "C", topic: "Game", tags: ["llm", "llms"] });

  await paste(instance, "d", { title: "No Digest", noDigest: true });

  return newest;
}

const MODEL_TASKS = ["proposals", "topic_proposals", "disagreement_proposals"] as const;

describe("each weekly model check has its own claim", () => {
  let library: Instance;

  beforeAll(async () => {
    const withoutDigest = await Instance.start({ secretKey: SECRET_KEY });
    try {
      await withoutDigest.setUp();
      await paste(withoutDigest, "without-digest", { title: "No Digest", noDigest: true });
      await saveProvider(withoutDigest);
      await nextSweep(withoutDigest);
      for (const task of MODEL_TASKS) {
        assert.deepEqual([claims(withoutDigest, task), jobsOf(withoutDigest, task)], [[], []]);
      }
    } finally {
      await withoutDigest.close();
    }

    library = await Instance.start({ secretKey: SECRET_KEY });
    await library.setUp();
    await seedLibrary(library);
    await nextSweep(library);
    for (const task of MODEL_TASKS) {
      assert.deepEqual([claims(library, task), jobsOf(library, task)], [[], []]);
    }

    await saveProvider(library);
    await nextSweep(library);
  });

  afterAll(() => library.close());

  const close = () => {
    library.database.exec(
      "update jobs set state = 'done', claim_expires = null where kind in (?, ?, ?)",
      ...MODEL_TASKS,
    );
  };

  MODEL_TASKS.forEach((task) => {
    it(`claims ${task} only with a saved Provider and a Digest, once per week`, async () => {
      const claimed = claims(library, task);
      const others = MODEL_TASKS.filter((other) => other !== task);
      const otherClaims = () => others.map((other) => claims(library, other));
      const untouched = otherClaims();

      assert.equal(claimed.length, 1);
      assert.equal(jobsOf(library, task).length, 1);

      const otherJobs = () => others.map((kind) => jobsOf(library, kind).length);
      const priorJobs = otherJobs();

      close();
      await nextSweep(library);
      assert.equal(jobsOf(library, task).length, 1);
      assert.deepEqual(claims(library, task), claimed);

      close();
      moveClaimBack(library, task);
      await nextSweep(library);
      assert.deepEqual(otherJobs(), priorJobs);
      assert.equal(jobsOf(library, task).length, 2);
      assert.deepEqual(otherClaims(), untouched);

      close();
      holdClaim(library, task, Date.now() + WEEK_MS + 60_000);
      await nextSweep(library);
      assert.deepEqual(otherJobs(), priorJobs);
      assert.equal(jobsOf(library, task).length, 3);
      assert.ok((claims(library, task)[0]?.last_run_at ?? Infinity) <= Date.now());

      close();
      releaseClaim(library, task);
      await nextSweep(library);
      assert.equal(jobsOf(library, task).length, 4);
      assert.deepEqual(otherClaims(), untouched);
      assert.deepEqual(otherJobs(), priorJobs);

      assert.equal(jobsOf(library, task).at(-1)?.state, "queued");
      moveClaimBack(library, task);
      const old = claims(library, task)[0]?.last_run_at;
      await nextSweep(library);
      assert.equal(jobsOf(library, task).length, 4);
      assert.ok((claims(library, task)[0]?.last_run_at ?? 0) > (old ?? Infinity));
    });
  });

  it("waits a whole week before it asks a model again", async () => {
    close();

    const before = MODEL_TASKS.map((task) => jobsOf(library, task).length);

    MODEL_TASKS.forEach((task) => {
      holdClaim(library, task, Date.now() - WEEK_MS + DAY_MS);
    });
    await nextSweep(library);
    assert.deepEqual(
      MODEL_TASKS.map((task) => jobsOf(library, task).length),
      before,
    );
  });
});
