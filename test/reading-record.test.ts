import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setImmediate } from "node:timers/promises";

import { createCopies } from "../web/src/copies.ts";
import { createItemWrites } from "../web/src/item-writes.ts";
import type { Measurement } from "../web/src/progress-sender.ts";
import { createReadingRecord } from "../web/src/reading-record.ts";
import { NO_OPENING, heldList, itemOf, ready } from "./list-fixtures.ts";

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

  it("sends nothing at a close when the owner did not move after the last record", () => {
    const { kept, record } = visit();

    record.flush();
    record.moved(40);
    record.keep();
    record.flush();
    record.moved(40);
    record.keep();

    assert.deepEqual(kept, [{ ...OPENED, percent: 40 }]);
  });
});

describe("a percent the Instance refused", () => {
  it("leaves again when the owner reaches it again", () => {
    const refusals: Array<() => void> = [];
    const kept: Array<Measurement> = [];
    const record = createReadingRecord(
      () => OPENED,
      {
        keep: (measurement, refused) => {
          kept.push(measurement);
          refusals.push(refused);
        },
        flush: () => {},
      },
      NO_OPENING,
    );

    record.moved(40);
    record.keep();
    record.moved(40);
    record.keep();
    assert.equal(kept.length, 1);
    for (const refused of refusals) refused();
    record.moved(40);
    record.keep();

    assert.deepEqual(kept, [
      { ...OPENED, percent: 40 },
      { ...OPENED, percent: 40 },
    ]);
  });
});

describe("a status read that settles two overlapping writes", () => {
  it("waits for the open write and counts only when no other left while it ran", async () => {
    const writes = createItemWrites();
    const held = heldList(ready([itemOf(7, 1)], null));
    const answers: Array<() => void> = [];
    const copies = createCopies(
      held,
      { writes, refresh: () => {}, restated: () => {}, reload: () => {} },
      (id) =>
        new Promise((resolve) => {
          answers.push(() => {
            resolve({ ...itemOf(id, 1), readingProgress: 40 });
          });
        }),
    );
    const open = writes.leave(7);
    const crossed = copies.confirm(7);

    await setImmediate();
    assert.equal(answers.length, 0);
    writes.settle(open, "answered");
    await setImmediate();
    writes.leave(7);
    answers[0]?.();
    assert.equal(await crossed, false);
    assert.equal(held.latest.current.known[0]?.readingProgress, null);
  });
});
