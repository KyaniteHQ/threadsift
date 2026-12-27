import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { RedditAccountStateSchema } from "../src/core/contract/reddit-account-contract.ts";

describe("the Extension reads the state of the Reddit account from every Instance", () => {
  it.each(["connected", "expired", "none"])(
    "reads %s without the read path that an older Instance does not send",
    (state) => {
      const answer = RedditAccountStateSchema.parse({ state, secretReady: true });

      assert.deepEqual(answer, { state });
    },
  );

  it("still reads a refused session", () => {
    const refused = { kind: "refused", reason: "secret-missing" };

    assert.deepEqual(RedditAccountStateSchema.parse(refused), refused);
  });
});
