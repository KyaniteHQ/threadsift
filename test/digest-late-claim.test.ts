import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { applyOutcome } from "../src/core/compose/job-finish.ts";
import { executeClaimed } from "../src/core/compose/jobs.ts";
import { digestHandler } from "../src/features/digest/core/digest-job.ts";
import { openJobOfKind } from "./bot-task-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { openDigestJobs, saveProvider, until } from "./library-fixtures.ts";
import {
  DIGEST,
  hopThreadOf,
  retryAfterDeferral,
  supplyDigest,
  toolsOf,
} from "./one-hop-fixtures.ts";
import { redditAddressOf } from "./reader-thread-fixtures.ts";

describe("a Digest job claimed before a caller sent a Digest publishes it without a model call", () => {
  it("makes no model call when the caller's Digest lands after the claim, and does not wait for a Provider's Retry-After when it lands during the refusal", async () => {
    const instance = await Instance.start({ secretKey: SECRET_KEY });

    try {
      await instance.setUp();

      const tools = toolsOf(instance);

      const { item } = await tools.paste(
        redditAddressOf("lateclaim1"),
        hopThreadOf("lateclaim1", { selftext: "Some text." }),
      );

      await instance.settledItem(item.id);
      await saveProvider(instance);

      const claimed = await openJobOfKind(instance, { kind: "digest", itemId: item.id });

      assert.equal(claimed.attemptSupplied, null);
      await supplyDigest(instance, item.id, DIGEST);

      const earlier = tools.aiTasks(item.id);

      await executeClaimed(instance.core, claimed);

      assert.deepEqual(tools.aiTasks(item.id), earlier);
      assert.equal((await instance.settledItem(item.id)).digestTitle, DIGEST.title);

      const { item: refusedItem } = await tools.paste(
        redditAddressOf("lateclaim2"),
        hopThreadOf("lateclaim2", { selftext: "Other text." }),
      );

      const refused = await openJobOfKind(instance, { kind: "digest", itemId: refusedItem.id });
      const deferral = await retryAfterDeferral(instance, refused);
      const beforeRefusal = tools.digestTasks(refusedItem.id);

      await supplyDigest(instance, refusedItem.id, DIGEST);
      await applyOutcome(instance.core, refused, deferral, digestHandler);

      await until(
        "the caller's Digest publishes without waiting for the Retry-After",
        async () => (await instance.detail(refusedItem.id)).digestTitle,
        (title) => title === DIGEST.title,
      );
      assert.deepEqual(tools.digestTasks(refusedItem.id), beforeRefusal);
    } finally {
      await instance.close();
    }
  });
});

describe("a Digest job whose attempts run out outside an attempt records why its last task failed", () => {
  it("marks the Item provider-down when the third claim expires after a model Provider could not be reached", async () => {
    const instance = await Instance.start({ secretKey: SECRET_KEY });

    try {
      await instance.setUp();
      await saveProvider(instance);

      const { item } = await toolsOf(instance).paste(
        redditAddressOf("spentclaim"),
        hopThreadOf("spentclaim", { selftext: "Some text." }),
      );

      await until(
        "the first attempt fails",
        () =>
          instance.database.rowCount(
            "jobs",
            "kind = 'digest' and state = 'queued' and attempts = 1",
          ),
        (failed) => failed === 1,
      );
      instance.database.exec(
        "update jobs set state = 'running', attempts = 2, claim_expires = 1 where kind = 'digest'",
      );
      await until(
        "the expired claim closes the job",
        () => {
          instance.core.jobs.wake();

          return openDigestJobs(instance, item.id);
        },
        (open) => open === 0,
      );

      assert.equal((await instance.detail(item.id)).digestFailure, "provider-down");
    } finally {
      await instance.close();
    }
  });
});

describe("a caller's Digest that replaces the one a job claimed gets attempts of its own", () => {
  it("publishes the caller's Digest that lands with unchanged content while the third claim is held, once that claim expires", async () => {
    const instance = await Instance.start({ secretKey: SECRET_KEY });

    try {
      await instance.setUp();
      await saveProvider(instance);

      const tools = toolsOf(instance);
      const address = redditAddressOf("spentsupplied");
      const content = hopThreadOf("spentsupplied", { selftext: "Some text." });
      const { item } = await tools.paste(address, content);

      await until(
        "the first attempt fails",
        () =>
          instance.database.rowCount(
            "jobs",
            "kind = 'digest' and state = 'queued' and attempts = 1",
          ),
        (failed) => failed === 1,
      );
      instance.database.exec(
        "update jobs set state = 'running', attempts = 2, claim_expires = ? where kind = 'digest'",
        Date.UTC(2100, 0, 1),
      );
      await tools.paste(address, content, DIGEST);
      await until(
        "the Paste settles with the caller's Digest waiting",
        () =>
          instance.database.rowCount(
            "items",
            "id = ? and generation = 1 and exists (select 1 from supplied_digests where item_id = items.id) and not exists (select 1 from jobs where item_id = items.id and kind <> 'digest' and state <> 'done')",
            item.id,
          ),
        (settled) => settled === 1,
      );
      instance.database.exec("update jobs set claim_expires = 1 where kind = 'digest'");
      await until(
        "the expired claim closes the job",
        () => {
          instance.core.jobs.wake();

          return openDigestJobs(instance, item.id);
        },
        (open) => open === 0,
      );

      const detail = await instance.detail(item.id);

      assert.equal(detail.digestFailure, null);
      assert.equal(detail.digestTitle, DIGEST.title);
    } finally {
      await instance.close();
    }
  });
});
