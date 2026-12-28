import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it, vi } from "vitest";

import type { FillAnswer } from "../src/core/contract/reddit-http.ts";
import { fillAnswers } from "../src/core/contract/thread-fill.ts";

const START = 1_700_000_000_000;

const FIRST: FillAnswer = { status: 200, text: "[]", remaining: null };

const HIDDEN = ["c1", "c2", "c3"];

async function requests(tookMs: (deadlineMs: number) => number, deadlineMs: number) {
  const sent: Array<readonly [string, number, number]> = [];

  const filling = fillAnswers(
    (address, limitMs) => {
      sent.push([address, Date.now() - START, limitMs]);

      return new Promise((resolve) => {
        setTimeout(() => {
          resolve(FIRST);
        }, tookMs(limitMs));
      });
    },
    { addressFor: (id) => id, postId: "p1", first: FIRST, hidden: HIDDEN },
    { deadlineMs, signal: null },
  );

  await vi.runAllTimersAsync();
  await filling;

  return sent;
}

describe("the requests that fill the hidden replies of a Reddit thread", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: START });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("go out at least half a second apart", async () => {
    assert.deepEqual(await requests(() => 0, 60_000), [
      ["c1", 500, 15_000],
      ["c2", 1000, 15_000],
      ["c3", 1500, 15_000],
    ]);
  });

  it("wait 15 seconds each for an answer, and no longer than the whole fill may take", async () => {
    assert.deepEqual(await requests((limitMs) => limitMs, 20_000), [
      ["c1", 500, 15_000],
      ["c2", 15_500, 4500],
    ]);
  });
});
