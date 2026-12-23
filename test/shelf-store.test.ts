import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setImmediate } from "node:timers/promises";

import type { OlderSwapRequest, Shelf, ShelfItem } from "../src/core/contract/shelf-contract.ts";
import { drawnShelf, shelfFace } from "../web/src/drawn-shelf.ts";
import type { ListQuery } from "../web/src/filters.ts";
import { createShelf, shelvedIds } from "../web/src/shelf.ts";
import type { ShelfAnswer } from "../web/src/shelf.ts";
import { COUNTS, NO_SEARCH, itemOf as listedItem, ready } from "./list-fixtures.ts";

const DAY = 1_766_448_000_000;

const itemOf = (id: number): ShelfItem => ({
  id,
  source: "article",
  title: `Item ${String(id)}`,
  normalizedUrl: `https://example.com/${String(id)}`,
  summary: null,
  digestTopic: null,
  digestTopicKey: null,
  digestTopicColor: null,
  image: null,
  cover: { kind: "quote", text: `Item ${String(id)}` },
  savedAt: DAY - 1,
  revision: 1,
  readingProgress: null,
  readToEnd: false,
});

const shelfOf = (older: number | null, reading: number | null = null): Shelf => ({
  day: DAY,
  reading: reading === null ? null : itemOf(reading),
  newToday: [],
  older: older === null ? null : itemOf(older),
  restoring: false,
});

const read = (older: number | null): ShelfAnswer => ({ kind: "read", shelf: shelfOf(older) });

interface Sent<Answer> {
  readonly answer: (answer: Answer) => Promise<void>;
  readonly fail: () => Promise<void>;
}

function held<Answer>(): Sent<Answer> & { readonly promise: Promise<Answer> } {
  const { promise, resolve, reject } = Promise.withResolvers<Answer>();

  return {
    promise,
    answer: async (answer) => {
      resolve(answer);
      await setImmediate();
    },
    fail: async () => {
      reject(new Error("no answer"));
      await setImmediate();
    },
  };
}

const last = <Each>(sent: ReadonlyArray<Each>): Each => sent.at(-1) ?? assert.fail("none sent");

function browser() {
  const reads: Array<Sent<ShelfAnswer> & { readonly signal: AbortSignal }> = [];
  const swaps: Array<Sent<ShelfItem> & { readonly request: OlderSwapRequest }> = [];
  const told: Array<string> = [];

  const store = createShelf({
    read: (signal) => {
      const { promise, ...sent } = held<ShelfAnswer>();

      reads.push({ ...sent, signal });

      return promise;
    },
    swap: (request) => {
      const { promise, ...sent } = held<ShelfItem>();

      swaps.push({ ...sent, request });

      return promise;
    },
    replaced: () => {
      told.push("replaced");
    },
    otherVersion: () => {
      told.push("other version");
    },
  });

  return {
    store,
    reads,
    swaps,
    told,
    lastRead: () => last(reads),
    lastSwap: () => last(swaps),
    older: () => store.shown().shelf?.older?.id ?? null,
    another: () => store.shown().another,
  };
}

async function opened(older: number | null = 1) {
  const tab = browser();

  tab.store.read();
  await tab.lastRead().answer(read(older));

  return tab;
}

async function swapping(older = 1) {
  const tab = await opened(older);

  tab.store.another();

  return tab;
}

describe("a read of the shelf", () => {
  it("ends the one before it, whose late answer changes nothing", async () => {
    const tab = await opened(1);

    tab.store.read();
    const earlier = tab.lastRead();
    tab.store.read();
    assert.equal(earlier.signal.aborted, true);
    await tab.lastRead().answer(read(2));
    await earlier.answer(read(3));
    assert.equal(tab.older(), 2);
  });

  it("settles the first draw also when it fails, and a failure later keeps what is shown", async () => {
    const tab = browser();

    assert.equal(tab.store.shown().settled, false);
    tab.store.read();
    await tab.lastRead().fail();
    assert.deepEqual(tab.store.shown(), { shelf: null, settled: true, another: "offered" });
    tab.store.read();
    await tab.lastRead().answer(read(1));
    tab.store.read();
    await tab.lastRead().fail();
    assert.equal(tab.older(), 1);
    assert.deepEqual(tab.told, []);
  });

  it("takes the shelf away and says that the versions differ when the Instance has no such route", async () => {
    const tab = await opened(1);

    tab.store.read();
    await tab.lastRead().answer({ kind: "no-route" });
    assert.equal(tab.store.shown().shelf, null);
    assert.deepEqual(tab.told, ["other version"]);
  });

  it("looks at the library again when the Instance holds another one", async () => {
    const tab = await opened(1);

    tab.store.read();
    await tab.lastRead().answer({ kind: "library-changed" });
    assert.deepEqual(tab.told, ["replaced"]);
  });
});

describe("Another", () => {
  it("ends a running read, sends one request for the pick that is shown, and shows the answer", async () => {
    const tab = await opened(1);

    tab.store.read();
    const running = tab.lastRead();
    tab.store.another();
    tab.store.another();
    assert.equal(running.signal.aborted, true);
    assert.equal(tab.another(), "swapping");
    assert.deepEqual(
      tab.swaps.map(({ request }) => request),
      [{ replaces: 1, day: DAY }],
    );
    await running.answer(read(3));
    assert.equal(tab.older(), 1);
    await tab.lastSwap().answer(itemOf(2));
    assert.equal(tab.older(), 2);
    assert.equal(tab.another(), "offered");
    assert.equal(tab.reads.length, 2, "an answered swap is no reason to read");
  });

  it("goes when the same Item comes back, until the next read", async () => {
    const tab = await swapping(1);

    await tab.lastSwap().answer(itemOf(1));
    assert.equal(tab.another(), "none");
    tab.store.another();
    assert.equal(tab.swaps.length, 1);
    tab.store.read();
    assert.equal(tab.another(), "none");
    await tab.lastRead().answer(read(1));
    assert.equal(tab.another(), "offered");
  });

  for (const [answered, id] of [
    ["another Item", 2],
    ["the same Item", 1],
  ] as const) {
    it(`keeps a read that is asked for meanwhile until ${answered} arrives, then reads once`, async () => {
      const tab = await swapping(1);

      tab.store.read();
      tab.store.read();
      assert.equal(tab.reads.length, 1);
      await tab.lastSwap().answer(itemOf(id));
      assert.equal(tab.older(), id);
      assert.equal(tab.another(), id === 1 ? "none" : "offered");
      assert.equal(tab.reads.length, 2);
      await tab.lastRead().answer(read(4));
      assert.equal(tab.older(), 4);
      tab.store.another();
      await tab.lastSwap().answer(itemOf(5));
      assert.equal(tab.reads.length, 2, "the noted read is spent");
    });
  }

  it("reads the shelf after a refusal or no answer, and is never sent again by itself", async () => {
    const tab = await swapping(1);

    await tab.lastSwap().fail();
    assert.equal(tab.older(), 1);
    assert.equal(tab.reads.length, 2);
    await tab.lastRead().answer(read(2));
    assert.equal(tab.older(), 2);
    assert.equal(tab.swaps.length, 1);
  });

  it("does nothing on a day without an older Item", async () => {
    const tab = await opened(null);

    tab.store.another();
    assert.equal(tab.swaps.length, 0);
  });
});

it("names each Item that the shelf holds", () => {
  assert.deepEqual(shelvedIds(null), []);
  assert.deepEqual(
    shelvedIds({ ...shelfOf(1, 1), newToday: [itemOf(2), itemOf(3)] }),
    [1, 2, 3, 1],
  );
});

it("draws the shelf without a search or filter, and only while it and the library hold an Item", () => {
  const shelf = shelfOf(5);
  const listed = [listedItem(5, 500)];
  const drawnFor = (filters: Readonly<Partial<ListQuery>>) =>
    drawnShelf(ready(listed, null, { ...NO_SEARCH, ...filters }), shelf);

  assert.equal(drawnFor({}), shelf);
  assert.equal(drawnFor({ view: "to-read" }), shelf);
  assert.equal(drawnFor({ q: "item" }), null);
  assert.equal(drawnFor({ source: "reddit" }), null);
  assert.equal(drawnShelf(ready(listed, null), shelfOf(null)), null);
  assert.equal(drawnShelf({ ...ready([], null), counts: { ...COUNTS, total: 0 } }, shelf), null);
});

it("draws an Item from the shelf's answer until the list holds a newer copy of it", () => {
  const shelved = itemOf(1);
  const copy = { ...listedItem(1, DAY), shownTitle: null, summary: "Two lines." };
  const image = { url: "/api/files/a.png", alt: "" };
  const { title, summary, digestTopicColor, cover } = shelved;
  const answered = { title, summary, digestTopicColor, cover, image };
  const faceBeside = (...listed: ReadonlyArray<typeof copy>) =>
    shelfFace(ready(listed, null), { ...shelved, image });

  assert.deepEqual(faceBeside(), answered, "outside the loaded rows");
  assert.deepEqual(faceBeside({ ...copy, revision: 1 }), answered, "the same revision");
  assert.deepEqual(faceBeside({ ...copy, revision: 2 }), {
    title: "example.com/1",
    summary: "Two lines.",
    digestTopicColor: null,
    image: null,
    cover: { kind: "place", text: "example.com" },
  });
});
