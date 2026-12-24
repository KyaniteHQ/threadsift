import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { fitThreadBody } from "../extension/lib/thread-body.ts";

const LINK = "https://www.reddit.com/r/sqlite/comments/abc123/online_backups/";

const MEBIBYTE = 1024 * 1024;

const LIMIT = 8 * MEBIBYTE;

describe("the Extension sends a thread body of at most 8 MiB and drops trailing answers to get there", () => {
  it("drops trailing answers until the body fits, and keeps the answers that stay in their order", () => {
    const answers = [
      "a".repeat(3 * MEBIBYTE),
      "b".repeat(3 * MEBIBYTE),
      "c".repeat(3 * MEBIBYTE),
    ] as const;
    const kept = fitThreadBody(LINK, ["thread", ...answers], false);

    assert.deepEqual(kept?.content, ["thread", answers[0], answers[1]]);
  });

  it("answers null when the first answer alone does not fit, so the caller saves the page instead", () => {
    const tooBig = "x".repeat(LIMIT + 1);

    assert.equal(fitThreadBody(LINK, [tooBig], false), null);
    assert.equal(fitThreadBody(LINK, [tooBig, "a reply"], false), null);
  });
});
