import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { applyOutcome } from "../src/core/compose/job-finish.ts";
import { executeClaimed } from "../src/core/compose/jobs.ts";
import { digestHandler } from "../src/features/digest/core/digest-job.ts";
import { openJobOfKind } from "./bot-task-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { saveProvider, until } from "./library-fixtures.ts";
import { DIGEST, hopThreadOf, retryAfterDeferral, toolsOf } from "./one-hop-fixtures.ts";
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

      assert.equal(claimed.attemptPending, null);
      instance.database.exec(
        "update items set pending_digest = ? where id = ?",
        JSON.stringify(DIGEST),
        item.id,
      );

      const earlier = tools.aiTasks(item.id);

      await executeClaimed(instance.core, claimed);

      assert.deepEqual(tools.aiTasks(item.id), [...earlier, { executor: "caller" }]);
      assert.equal((await instance.settledItem(item.id)).digestTitle, DIGEST.title);

      const { item: refusedItem } = await tools.paste(
        redditAddressOf("lateclaim2"),
        hopThreadOf("lateclaim2", { selftext: "Other text." }),
      );

      const refused = await openJobOfKind(instance, { kind: "digest", itemId: refusedItem.id });
      const deferral = await retryAfterDeferral(instance, refused);
      const beforeRefusal = tools.digestTasks(refusedItem.id);

      instance.database.exec(
        "update items set pending_digest = ? where id = ?",
        JSON.stringify(DIGEST),
        refusedItem.id,
      );
      await applyOutcome(instance.core, refused, deferral, digestHandler);

      await until(
        "the caller's Digest publishes without waiting for the Retry-After",
        async () => (await instance.detail(refusedItem.id)).digestTitle,
        (title) => title === DIGEST.title,
      );
      assert.deepEqual(tools.digestTasks(refusedItem.id), [
        ...beforeRefusal,
        { executor: "caller" },
      ]);
    } finally {
      await instance.close();
    }
  });
});
