import assert from "node:assert/strict";

import { it } from "vitest";

import { ageGroups } from "../web/src/library/age-groups.ts";

it("puts Items under Today, this week, this month and Older by the days since they were saved", () => {
  const now = new Date(2026, 5, 30, 12).getTime();
  const saved = [0, 1, 6, 7, 29, 30].map((days) => ({
    days,
    savedAt: new Date(2026, 5, 30 - days, 23).getTime(),
  }));

  assert.deepEqual(
    ageGroups(saved, now).map(({ label, items }) => [label, items.map(({ days }) => days)]),
    [
      ["Today", [0]],
      ["Earlier this week", [1, 6]],
      ["Earlier this month", [7, 29]],
      ["Older", [30]],
    ],
  );
});
