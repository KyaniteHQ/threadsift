import assert from "node:assert/strict";

import { it, vi } from "vitest";

import type { Shelf } from "../src/core/contract/shelf-contract.ts";
import { items } from "../src/core/schema/schema.ts";
import { createShelf } from "../web/src/store/shelf.ts";
import { container, marked, storedReading } from "./reading-fixtures.ts";
import { filled, older as olderShown, onOneDay, shelf, swap } from "./shelf-fixtures.ts";
import type { Asked } from "./shelf-fixtures.ts";

const shelved = (id: number): Shelf => ({
  day: 1,
  reading: null,
  newToday: [],
  restoring: false,
  older: {
    id,
    source: "article",
    title: null,
    normalizedUrl: "https://shelf.example/older",
    summary: null,
    digestTopic: null,
    digestTopicKey: null,
    digestTopicColor: null,
    image: null,
    cover: null,
    savedAt: 1,
    revision: 1,
    readingProgress: null,
    readToEnd: false,
  },
});

it("says Another failed only while the older Item that it could not replace stays", async () => {
  let stored = shelved(1);
  const store = createShelf({
    read: () => Promise.resolve({ kind: "read", shelf: stored }),
    swap: () => Promise.reject(new Error("The answer was lost.")),
    replaced: () => {},
    otherVersion: () => {},
  });
  const shows = (older: number, another: string) =>
    vi.waitFor(() => {
      const shown = store.shown();

      assert.deepEqual([shown.shelf?.older?.id, shown.another], [older, another]);
    });

  store.read();
  await shows(1, "offered");
  store.another();
  await shows(1, "failed");
  stored = shelved(2);
  store.read();
  await shows(2, "offered");
});

const libraryOf = (today: number) => [
  {},
  { readingProgress: 30 },
  { readingProgress: 60 },
  { savedAt: today },
  { savedAt: today + 1 },
  { savedAt: today + 2 },
  { savedAt: today + 3 },
  { savedAt: today + 4, readingProgress: 20 },
];

for (const target of [container]) {
  it(`${target.name} fills the shelf with the remembered Item, 3 Items of today and the older Item, and shows no Item twice`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;

    await onOneDay(async (today) => {
      const [old = 0, first = 0, second = 0, a = 0, b = 0, c = 0, d = 0, e = 0] = await filled(
        db,
        today,
        libraryOf(today),
      );
      const places = async (asked: Asked = {}) => {
        const { reading, newToday, older } = await shelf(instance, asked);

        return [reading?.id ?? null, newToday.map(({ id }) => id), older?.id ?? null];
      };

      assert.deepEqual(await places(), [e, [d, c, b], old]);
      assert.deepEqual(await places({ reading: first }), [first, [e, d, c], old]);
      assert.deepEqual(await places({ reading: old }), [e, [d, c, b], old], "an Unread Item");
      assert.deepEqual(await places({ reading: 9_999_999 }), [e, [d, c, b], old], "no Item");
      assert.deepEqual(await places({ without: [e] }), [second, [d, c, b], old]);
      assert.deepEqual(
        await places({ reading: first, without: [first, e] }),
        [second, [d, c, b], old],
        "the remembered Item and its fallback",
      );
      assert.deepEqual(
        await places({ reading: first, without: [e, d, c, b] }),
        [first, [a], old],
        "four of today's Items",
      );
      assert.deepEqual(
        await places({ without: [old] }),
        [e, [d, c, b], old],
        "the older Item stays, because it is stored",
      );

      const { revision } = await storedReading(db, first);

      await marked(instance, first, { read: true, itemRevision: revision });
      assert.deepEqual(await places({ reading: first }), [e, [d, c, b], old], "a Read Item");
      await db.update(items).set({ readingProgress: null });
      assert.deepEqual(
        await places({ reading: second }),
        [null, [e, d, c], old],
        "none is Started",
      );

      const next = await swap(instance, { replaces: old, day: today });

      assert.notEqual(next, old);
      assert.equal(
        await olderShown(instance),
        next,
        "Another replaces the older Item and keeps it",
      );

      const [alone = 0] = await filled(db, today, [{}]);

      assert.equal(await olderShown(instance), alone);
      assert.equal(
        await swap(instance, { replaces: alone, day: today }),
        alone,
        "Another keeps the only older Item",
      );
      assert.equal(await olderShown(instance), alone);
    });
  });
}
