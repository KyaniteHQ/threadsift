import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { createReadingRecord } from "../web/src/reader/reading-record.ts";
import type { Measurement } from "../web/src/store/progress-sender.ts";

const OPENED = { database: "library", revision: 1, itemRevision: 3 };
const MARKED = { ...OPENED, itemRevision: 4 };

function visit() {
  const kept: Array<Measurement> = [];
  const noted: Array<"acted" | "fitted"> = [];
  let at = OPENED;
  const record = createReadingRecord(
    () => at,
    {
      keep: (measurement) => {
        kept.push(measurement);
      },
      flush: (measurement) => {
        if (measurement !== null) kept.push(measurement);
      },
    },
    {
      acted: () => {
        noted.push("acted");
      },
      fitted: () => {
        noted.push("fitted");
      },
    },
  );

  return {
    kept,
    noted,
    record,
    marked: () => {
      at = MARKED;
    },
  };
}

describe("a visit measures only what the owner did on the revision of that moment", () => {
  it("completes a short Item only while nothing changed since the opening", () => {
    const still = visit();
    const changed = visit();
    const scrolled = visit();

    changed.marked();
    scrolled.record.moved(null);
    for (const { record } of [still, changed, scrolled]) record.fits();

    assert.deepEqual(still.kept, [{ ...OPENED, percent: 100 }]);
    assert.deepEqual(
      [still, changed, scrolled].map(({ noted }) => noted),
      [["fitted"], [], ["acted"]],
    );
    assert.deepEqual(changed.kept, []);
    assert.deepEqual(scrolled.kept, []);
  });

  it("carries the completion of this revision, and none after a mark as unread", () => {
    const { kept, record, marked } = visit();

    record.moved(100);
    record.moved(70);
    record.keep();
    marked();
    record.moved(60);
    record.flush();

    assert.deepEqual(kept, [
      { ...OPENED, percent: 70, readToEnd: true },
      { ...MARKED, percent: 60 },
    ]);
  });
});
