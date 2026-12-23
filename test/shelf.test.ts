import assert from "node:assert/strict";
import { it } from "node:test";

import { eq } from "drizzle-orm";

import { OlderSwapResponseSchema, SHELF_WITHOUT_MAX } from "../src/core/contract/shelf-contract.ts";
import type { ShelfItem } from "../src/core/contract/shelf-contract.ts";
import { DAY_MS } from "../src/core/contract/time-units.ts";
import { digests, items } from "../src/core/kernel/schema.ts";
import { inOrder } from "./library-fixtures.ts";
import { TARGETS, marked, storedReading } from "./reading-fixtures.ts";
import { TODAY, filled, shelf, shelfAnswer, storedDays } from "./shelf-fixtures.ts";
import type { Asked } from "./shelf-fixtures.ts";

const LIBRARY = [
  {},
  { readingProgress: 30 },
  { readingProgress: 60 },
  { savedAt: TODAY },
  { savedAt: TODAY + 1 },
  { savedAt: TODAY + 2 },
  { savedAt: TODAY + 3 },
  { savedAt: TODAY + 4, readingProgress: 20 },
];

type Texts = Readonly<Pick<ShelfItem, "id" | "title" | "summary">>;

const texts = (shown: ReadonlyArray<Texts | null>) =>
  shown.map((item) => (item === null ? null : [item.id, item.title, item.summary]));

const fetched = (id: number) => [id, "Fetched", null];

for (const target of TARGETS) {
  it(`${target.name} fills the shelf with the remembered Item, 3 Items of today and the older Item, and shows no Item twice`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const [old = 0, first = 0, second = 0, a = 0, b = 0, c = 0, d = 0, e = 0] = await filled(
      db,
      TODAY,
      LIBRARY,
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
    assert.deepEqual(await places({ reading: second }), [null, [e, d, c], old], "none is Started");
  });

  it(`${target.name} answers each Item of the shelf with its reading state and Item revision, and only to a request it can read`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const [old = 0, today = 0] = await filled(db, TODAY, [
      {
        title: "Fetched",
        source: "other",
        kind: "link",
        normalizedUrl: "https://example.com/old",
      },
      {
        savedAt: TODAY,
        title: "Today",
        normalizedUrl: "https://example.com/today",
        readingProgress: 100,
      },
    ]);

    await db.insert(digests).values({
      itemId: old,
      title: "Clean",
      summary: "Two lines.",
      keyPoints: [],
      generation: 0,
      createdAt: 1,
    });

    const { revision } = await storedReading(db, old);

    assert.deepEqual(await shelf(instance), {
      day: TODAY,
      reading: null,
      newToday: [
        {
          id: today,
          source: "article",
          title: "Today",
          normalizedUrl: "https://example.com/today",
          summary: null,
          digestTopic: null,
          digestTopicKey: null,
          digestTopicColor: null,
          image: null,
          cover: { kind: "quote", text: "Text." },
          savedAt: TODAY,
          revision: 0,
          readingProgress: 100,
          readToEnd: true,
        },
      ],
      older: {
        id: old,
        source: "other",
        title: "Clean",
        normalizedUrl: "https://example.com/old",
        summary: "Two lines.",
        digestTopic: null,
        digestTopicKey: null,
        digestTopicColor: null,
        image: null,
        cover: { kind: "quote", text: "Text." },
        savedAt: TODAY - 3 * DAY_MS,
        revision,
        readingProgress: null,
        readToEnd: false,
      },
      restoring: false,
    });

    const most = Array.from({ length: SHELF_WITHOUT_MAX }, (_, at) => at + 1);

    await db.update(items).set({ resurfacedOn: null }).where(eq(items.id, old));
    assert.equal((await shelfAnswer(instance, { without: [...most, 51] })).status, 400);
    assert.equal((await shelfAnswer(instance, { reading: 0 })).status, 400);
    assert.equal((await shelfAnswer(instance, { without: [1, 0] })).status, 400);
    assert.equal((await shelfAnswer(instance, { library: "another" })).status, 412);
    await inOrder([null, { replaces: 0, day: TODAY }, { replaces: old, day: 5 }], async (body) => {
      assert.equal((await instance.send("POST", "/api/shelf/older", body)).status, 400);
    });
    assert.deepEqual(await storedDays(db, TODAY), { [old]: null, [today]: null });
    assert.equal((await shelfAnswer(instance, { without: most })).status, 200);
  });

  it(`${target.name} shows no title or Summary of a Digest ahead of its Item on the shelf or after Another`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const [reading = 0, today = 0, old = 0] = await filled(db, TODAY, [
      { title: "Fetched", readingProgress: 30 },
      { title: "Fetched", savedAt: TODAY },
      { title: "Fetched", resurfacedOn: TODAY },
    ]);

    await db.insert(digests).values(
      [reading, today, old].map((itemId) => ({
        itemId,
        title: "Ahead",
        summary: "Of a later text.",
        keyPoints: [],
        generation: 1,
        createdAt: 1,
      })),
    );

    const shown = await shelf(instance);

    assert.deepEqual(texts([shown.reading, ...shown.newToday, shown.older]), [
      fetched(reading),
      fetched(today),
      fetched(old),
    ]);

    const swapped = await instance.read("POST", "/api/shelf/older", OlderSwapResponseSchema, {
      replaces: old,
      day: TODAY,
    });

    assert.deepEqual(texts([swapped.older]), [fetched(reading)]);
  });
}
