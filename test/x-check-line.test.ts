import assert from "node:assert/strict";
import { it } from "node:test";

import type { XCheckRunView } from "../src/core/contract/x-api-contract.ts";
import { checkLine } from "../web/src/x-check-line.ts";

const ENDED = Date.UTC(2026, 11, 23, 13, 58);
const DONE: XCheckRunView = {
  state: "done",
  startedAt: ENDED - 60_000,
  endedAt: ENDED,
  slice: "all",
  ids: 214,
  looked: 214,
  removed: 1,
  refreshed: 3,
  reason: null,
};
const NEXT_DAY = ENDED + 24 * 60 * 60 * 1000;

it("says only the day of the last check, and keeps the numbers and the time for the help", () => {
  assert.deepEqual(checkLine(DONE, "schedule", ENDED), {
    text: "Last check: today",
    detail: "214 checked, 1 removed, 3 refreshed. Finished 2026-12-23 13:58 UTC.",
  });
  assert.equal(checkLine(DONE, "schedule", NEXT_DAY)?.text, "Last check: 1d ago");
});

it("shows why a check stopped, because the owner can act on it", () => {
  assert.deepEqual(
    checkLine(
      { ...DONE, state: "failed", slice: "old", reason: "api-out-of-credits" },
      "schedule",
      ENDED,
    ),
    {
      text: "Last check: stopped today. X reports no credit left on your developer account. Check the balance in X’s developer console. The daily check tries again within the hour.",
      detail:
        "Stopped 2026-12-23 13:58 UTC. X didn’t finish in time, so the daily check runs in two parts. This one checked posts older than a year.",
    },
  );
});

it("names a run of Check now apart from the daily check", () => {
  assert.equal(checkLine(DONE, "manual", ENDED)?.text, "Check now: today");
});

it("shows no line before the first check", () => {
  assert.equal(checkLine({ ...DONE, state: "never", endedAt: null }, "schedule", ENDED), null);
});
