import assert from "node:assert/strict";

import { describe, it, vi } from "vitest";

import type { ReadingState } from "../src/core/contract/item-contract.ts";
import { createReadingRecord } from "../web/src/reader/reading-record.ts";
import type { Measurement } from "../web/src/store/progress-sender.ts";

const OPENED = { database: "library", revision: 1, itemRevision: 3 };
const MARKED = { ...OPENED, itemRevision: 4 };

function visit(after: (refused: () => void) => void = () => {}) {
  const kept: Array<Measurement> = [];
  const noted: Array<"acted" | "fitted"> = [];
  let at = OPENED;
  let state: ReadingState = "unread";
  const record = createReadingRecord(
    { identity: () => at, state: () => state },
    {
      keep: (measurement, refused) => {
        kept.push(measurement);
        after(refused);
      },
      flush: (measurement, refused) => {
        if (measurement === null) return;

        kept.push(measurement);
        after(refused);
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
    turned: (next: ReadingState) => {
      state = next;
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

  it("sends a place again on leaving when its save failed, unless a newer one waits", () => {
    const sent: Array<Measurement> = [];
    const refusals: Array<() => void> = [];
    const take = (measurement: Measurement | null, refused: () => void) => {
      if (measurement === null) return;

      sent.push(measurement);
      refusals.push(refused);
    };
    const record = createReadingRecord(
      { identity: () => OPENED, state: () => "unread" },
      { keep: take, flush: take },
      { acted: () => {}, fitted: () => {} },
    );

    record.moved(40);
    record.keep();
    refusals.at(-1)?.();
    record.flush();
    record.moved(50);
    record.keep();
    record.moved(60);
    refusals.at(-1)?.();
    record.flush();

    assert.deepEqual(
      sent.map(({ percent }) => percent),
      [40, 40, 50, 60],
    );
  });

  it("leaves an old place unsent, because another device may have read on", (t) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    t.onTestFinished(() => {
      vi.useRealTimers();
    });

    const sent: Array<Measurement> = [];
    const take = (measurement: Measurement | null, refused: () => void) => {
      if (measurement === null) return;

      sent.push(measurement);
      refused();
    };
    const record = createReadingRecord(
      { identity: () => OPENED, state: () => "unread" },
      { keep: take, flush: take },
      { acted: () => {}, fitted: () => {} },
    );

    record.moved(40);
    record.keep();
    vi.setSystemTime(Date.now() + 6 * 60_000);
    record.flush();
    assert.equal(sent.length, 1);

    record.moved(50);
    record.flush();
    assert.deepEqual(
      sent.map(({ percent }) => percent),
      [40, 50],
    );
  });

  it("sends a refused place again for the newer version of the Item, but does not mark that as read", () => {
    const { kept, record, marked } = visit((refused) => {
      refused();
    });

    record.moved(100);
    record.keep();
    marked();
    record.flush();

    assert.deepEqual(kept, [
      { ...OPENED, percent: 100, readToEnd: true },
      { ...MARKED, percent: 99 },
    ]);
  });

  it("does not send a refused place again after a mark as unread", () => {
    const { kept, record, marked, turned } = visit((refused) => {
      refused();
    });

    turned("started");
    record.moved(60);
    record.keep();
    marked();
    turned("unread");
    record.flush();

    assert.deepEqual(kept, [{ ...OPENED, percent: 60 }]);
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
