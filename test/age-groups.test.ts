import assert from "node:assert/strict";

import { afterEach, describe, it, vi } from "vitest";

import { ageGroups } from "../web/src/library/age-groups.ts";

type Day = readonly [year: number, month: number, day: number, hour?: number, minute?: number];

const at = ([year, month, day, hour = 12, minute = 0]: Day): number =>
  new Date(year, month - 1, day, hour, minute).getTime();

const labels = (now: Day, saved: ReadonlyArray<Day>): ReadonlyArray<string> =>
  saved.map((day) => ageGroups([{ savedAt: at(day) }], at(now))[0]?.label ?? "");

describe("the group of an Item by the day it was saved", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("keeps the Items of one group together in their order", () => {
    const saved = [
      [2026, 11, 18, 9],
      [2026, 11, 18, 8],
      [2026, 11, 17],
      [2026, 11, 16],
      [2026, 11, 2],
      [2026, 10, 31],
      [2026, 10, 1],
      [2025, 11, 18],
    ] as const satisfies ReadonlyArray<Day>;
    const items = saved.map((day, id) => ({ id, savedAt: at(day) }));

    assert.deepEqual(
      ageGroups(items, at([2026, 11, 18])).map(({ label, items: rows }) => [
        label,
        rows.map(({ id }) => id),
      ]),
      [
        ["Today", [0, 1]],
        ["Yesterday", [2]],
        ["Earlier this week", [3]],
        ["Earlier this month", [4]],
        ["October 2026", [5, 6]],
        ["November 2025", [7]],
      ],
    );
  });

  it("changes at midnight, and takes an Item that is ahead of the clock for one of today", () => {
    const first = [2026, 11, 18, 0, 0] as const;

    assert.deepEqual(
      labels(first, [
        [2026, 11, 19, 1],
        [2026, 11, 18, 0, 0],
        [2026, 11, 17, 23, 59],
        [2026, 11, 17, 0, 0],
        [2026, 11, 16, 23, 59],
      ]),
      ["Today", "Today", "Yesterday", "Yesterday", "Earlier this week"],
    );
  });

  it("starts the week on Monday", () => {
    const friday = [2026, 11, 13] as const;
    const monday = [2026, 11, 16] as const;

    assert.deepEqual(labels([2026, 11, 22], [monday, [2026, 11, 15], friday]), [
      "Earlier this week",
      "Earlier this month",
      "Earlier this month",
    ]);
    assert.deepEqual(labels(monday, [[2026, 11, 15], friday]), ["Yesterday", "Earlier this month"]);
  });

  it("names a day before the first of the month by its week, then by its month", () => {
    assert.deepEqual(
      labels(
        [2027, 1, 1],
        [
          [2026, 12, 31],
          [2026, 12, 28],
          [2026, 12, 27],
          [2026, 1, 1],
        ],
      ),
      ["Yesterday", "Earlier this week", "December 2026", "January 2026"],
    );
  });

  it.each([
    { zone: "Pacific/Kiritimati", label: "Today" },
    { zone: "Europe/Istanbul", label: "Yesterday" },
    { zone: "Pacific/Pago_Pago", label: "Today" },
  ])("counts the days of the reader's own time zone: $zone", ({ zone, label }) => {
    vi.stubEnv("TZ", zone);

    const savedAt = Date.UTC(2026, 10, 30, 20);
    const now = Date.UTC(2026, 11, 1, 9, 30);

    assert.equal(new Intl.DateTimeFormat().resolvedOptions().timeZone, zone);
    assert.equal(ageGroups([{ savedAt }], now)[0]?.label, label);
  });

  it("names the month of the reader's own time zone", () => {
    const savedAt = Date.UTC(2026, 9, 31, 23);
    const now = Date.UTC(2026, 11, 20);
    const monthIn = (zone: string) => {
      vi.stubEnv("TZ", zone);

      return ageGroups([{ savedAt }], now)[0]?.label;
    };

    assert.equal(monthIn("Europe/Istanbul"), "November 2026");
    assert.equal(monthIn("America/New_York"), "October 2026");
  });

  it("counts a day of 23 or 25 hours as one", () => {
    vi.stubEnv("TZ", "Europe/Berlin");

    assert.deepEqual(labels([2026, 3, 30, 0, 30], [[2026, 3, 29, 0, 30]]), ["Yesterday"]);
    assert.deepEqual(labels([2026, 10, 25, 23, 30], [[2026, 10, 24, 23, 45]]), ["Yesterday"]);
  });
});
