import assert from "node:assert/strict";

import { eq, inArray } from "drizzle-orm";
import { it } from "vitest";

import type { CountedName } from "../src/core/contract/filter-counts-contract.ts";
import { ITEM_SORTS, ITEM_VIEWS } from "../src/core/contract/item-contract.ts";
import type { ItemSort } from "../src/core/contract/item-contract.ts";
import {
  ItemListResponseSchema,
  ItemPageResponseSchema,
} from "../src/core/contract/item-route-wire.ts";
import { among } from "../src/core/kernel/sql-expressions.ts";
import { itemTags, items, tags, topics } from "../src/core/schema/schema.ts";
import { fetchedPartWrites } from "../src/features/item/core/search.ts";
import type { Instance } from "./instance.ts";
import { inOrder } from "./library-fixtures.ts";
import { container, readingState, storedItem } from "./reading-fixtures.ts";

const STATES = [
  { readingProgress: null, readToEnd: false },
  { readingProgress: 40, readToEnd: false },
  { readingProgress: 100, readToEnd: false },
  { readingProgress: null, readToEnd: true },
  { readingProgress: 40, readToEnd: true },
  { readingProgress: 100, readToEnd: true },
] as const;

type State = (typeof STATES)[number];

interface Stored {
  readonly id: number;
  readonly at: number;
  readonly savedAt: number;
  readonly postedAt: number | null;
}

const SHOWN = {
  "to-read": ["Unread", "Started 40"],
  started: ["Started 40"],
  all: ["Unread", "Started 40", "Read 100", "Read", "Read 40"],
} as const;

const COMBINED = { q: "alpha", source: "article", topic: "one", tag: "red" };

const FILTERS: ReadonlyArray<Readonly<Partial<typeof COMBINED>>> = [
  {},
  { q: COMBINED.q },
  { source: COMBINED.source },
  { topic: COMBINED.topic },
  { tag: COMBINED.tag },
  COMBINED,
];

const LIBRARY = 330;

const LIBRARY_STATES: ReadonlyArray<State> = [STATES[1], ...STATES, STATES[1]];

const newestId = (a: Stored, b: Stored) => b.id - a.id;

const ORDERED = {
  "saved-newest": (a, b) => b.savedAt - a.savedAt || newestId(a, b),
  "saved-oldest": (a, b) => a.savedAt - b.savedAt || a.id - b.id,
  "posted-newest": (a, b) =>
    (b.postedAt ?? Number.NEGATIVE_INFINITY) - (a.postedAt ?? Number.NEGATIVE_INFINITY) ||
    newestId(a, b),
} as const satisfies Readonly<Record<ItemSort, (a: Stored, b: Stored) => number>>;

function countOf(counts: ReadonlyArray<Pick<CountedName, "key" | "count">>, key: string) {
  return counts.find((entry) => entry.key === key)?.count;
}

async function filled(instance: Instance) {
  const { db } = instance.core;
  const [topic, tag] = await Promise.all([
    db.insert(topics).values({ key: "one", name: "One" }).returning({ id: topics.id }),
    db.insert(tags).values({ key: "red", name: "Red" }).returning({ id: tags.id }),
  ]);
  const stored: Array<Stored> = [];

  await inOrder(
    Array.from({ length: LIBRARY }, (_, at) => at),
    async (at) => {
      const dates = {
        savedAt: 1000 + ((at * 7) % 41),
        postedAt: at % 3 === 0 ? null : 500 + ((at * 11) % 31),
      };
      const id = await storedItem(db, {
        ...dates,
        ...(at % 7 === 0 ? { source: "other", kind: "link" } : null),
        topicId: at % 5 === 0 ? null : (topic[0]?.id ?? null),
        ...stateAt(at),
      });
      const [first, ...rest] = fetchedPartWrites(db, eq(items.id, id), {
        title: at % 11 === 0 ? "Beta" : "Alpha",
        postText: "Text.",
      });

      assert.ok(first !== undefined);
      await db.batch([
        first,
        ...rest,
        ...(at % 13 === 0
          ? []
          : [db.insert(itemTags).values({ itemId: id, tagId: tag[0]?.id ?? 0 })]),
      ]);
      stored.push({ id, at, ...dates });
    },
  );

  return stored;
}

function stateAt(at: number): State {
  return LIBRARY_STATES[at % LIBRARY_STATES.length] ?? STATES[0];
}

function matches(at: number, { q, source, topic, tag }: Readonly<Partial<typeof COMBINED>>) {
  return (
    (q === undefined || at % 11 !== 0) &&
    (source === undefined || at % 7 !== 0) &&
    (topic === undefined || at % 5 !== 0) &&
    (tag === undefined || at % 13 !== 0)
  );
}

for (const target of [container]) {
  it(`${target.name} lists and counts each pair of percent and mark in the views it belongs to, and refuses another view`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const [topic] = await db
      .insert(topics)
      .values({ key: "one", name: "One" })
      .returning({ id: topics.id });

    await inOrder(STATES, async (state) => {
      await storedItem(db, { ...state, topicId: topic?.id ?? null });
    });

    const listed = (query: string) =>
      instance.read("GET", `/api/items${query}`, ItemListResponseSchema);

    const every = await listed("");
    const want = await Promise.all(every.items.map(({ id }) => readingState(db, id)));

    await inOrder(ITEM_VIEWS, async (view) => {
      const { items: rows, counts } = await listed(`?view=${view}`);
      const states = await Promise.all(rows.map(({ id }) => readingState(db, id)));
      const shown: ReadonlyArray<string> = SHOWN[view];
      assert.deepEqual(
        states,
        want.filter((state) => shown.includes(state)),
        view,
      );
      assert.equal(countOf(counts.sources, "article"), rows.length, view);
      assert.equal(countOf(counts.topics, "one"), rows.length, view);
      assert.equal(counts.total, STATES.length, view);
    });

    assert.deepEqual(await listed("?view=all"), every);
    assert.equal((await instance.send("GET", "/api/items?view=read")).status, 400);
    assert.equal((await instance.send("GET", "/api/items?view=")).status, 400);
  });

  it(`${target.name} pages a view in each order and under each filter, and skips and repeats no Item whose state stayed while others changed`, async (t) => {
    const { instance } = await target(t);
    const { db } = instance.core;
    const stored = await filled(instance);
    const reset = async () => {
      const [first, ...rest] = STATES.map((state) =>
        db
          .update(items)
          .set(state)
          .where(
            among(
              items.id,
              stored.filter(({ at }) => stateAt(at) === state).map(({ id }) => id),
            ),
          ),
      );

      assert.ok(first !== undefined);
      await db.batch([first, ...rest]);
    };
    const walks = FILTERS.map((filters) => ({
      view: ITEM_VIEWS[0],
      sort: ITEM_SORTS[0],
      filters,
    }));
    let reads = 0;

    await inOrder(walks, async ({ view, sort, filters }) => {
      const what = JSON.stringify({ view, sort, filters });
      const changed = new Set<number>();
      const got: Array<number> = [];
      let pages = 0;

      await reset();

      const read = async (cursor: string | null): Promise<void> => {
        const params = new URLSearchParams({ view, sort, ...filters });

        if (cursor !== null) params.set("cursor", cursor);

        const page = await instance.read(
          "GET",
          `/api/items?${params.toString()}`,
          ItemPageResponseSchema,
        );

        pages += 1;
        reads += 1;
        got.push(...page.items.map(({ id }) => id));

        if (page.next === null) return;

        const picked = [page.items.at(-1)?.id, stored[(reads * 37) % LIBRARY]?.id].flatMap((id) =>
          id === undefined ? [] : [id],
        );

        for (const id of picked) changed.add(id);
        await db
          .update(items)
          .set(stateAt(reads * 5 + 1))
          .where(inArray(items.id, picked));
        await read(page.next);
      };

      await read(null);

      const shown: ReadonlyArray<State> = {
        "to-read": STATES.slice(0, 2),
        started: STATES.slice(1, 2),
        all: STATES,
      }[view];
      const want = stored
        .filter(({ at }) => shown.includes(stateAt(at)) && matches(at, filters))
        .toSorted(ORDERED[sort])
        .map(({ id }) => id);
      const still = (ids: ReadonlyArray<number>) => ids.filter((id) => !changed.has(id));

      assert.ok(pages > 1, `${what} reads a second page`);
      assert.equal(new Set(got).size, got.length, what);
      assert.deepEqual(still(got), still(want), what);
    });
  });
}
