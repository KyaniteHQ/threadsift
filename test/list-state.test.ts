import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { ListItem as Item } from "../src/core/contract/item-wire.ts";
import { queryOf } from "../web/src/filters.ts";
import type { ListQuery } from "../web/src/filters.ts";
import { appended, endCursor, loaded } from "../web/src/list-answers.ts";
import {
  needsReload,
  readFor,
  withKnown,
  withMore,
  withRead,
  withReadingProgress,
  withoutItem,
} from "../web/src/list-state.ts";
import type { ListState, Ready } from "../web/src/list-state.ts";
import { COUNTS, NO_SEARCH, OLDEST, idsOf, itemOf, ready, readyOf } from "./list-fixtures.ts";

const FIVE = itemOf(5, 500);
const FOUR = itemOf(4, 400);
const SEARCH_A: ListQuery = { ...NO_SEARCH, q: "a" };
const SEARCH_B: ListQuery = { ...NO_SEARCH, q: "b" };
const QUERY_A = queryOf(SEARCH_A);
const QUERY_B = queryOf(SEARCH_B);

const moreOf = (list: Readonly<ListState>) => readyOf(list).more;

const POSTED: ListQuery = { ...NO_SEARCH, sort: "posted-newest" };

const postedOf = (id: number, savedAt: number, postedAt: number | null): Item => ({
  ...itemOf(id, savedAt),
  postedAt,
});

const placing = (list: Ready, item: Item): ListState =>
  withRead(withKnown(list, item), { ...item, title: "Item, renamed" });
const moving = (list: Ready, item: Item): ListState =>
  withRead(withKnown(list, item), { ...item, source: "x" });
const renaming = (list: Ready): ListState => withRead(list, { ...FIVE, title: "Item 5, renamed" });
const page = (items: ReadonlyArray<Item>, next: string | null) => ({ items, next });

describe("a changed Item that the list holds only apart is placed by its saved date and id", () => {
  it("puts it between the rows it sorts between", () => {
    assert.deepEqual(idsOf(placing(ready([FIVE, FOUR], null), itemOf(9, 450))), [5, 9, 4]);
    assert.deepEqual(idsOf(placing(ready([FOUR, FIVE], null, OLDEST), itemOf(9, 450))), [4, 9, 5]);

    const dated = ready([postedOf(1, 100, 900), postedOf(2, 900, 500)], null, POSTED);

    assert.deepEqual(idsOf(placing(dated, postedOf(3, 50, 700))), [1, 3, 2]);
    assert.deepEqual(idsOf(placing(dated, postedOf(4, 999, null))), [1, 2, 4]);
    assert.deepEqual(idsOf(placing(dated, postedOf(5, 10, 0))), [1, 2, 5]);
  });

  it("puts it before a row saved in the same millisecond when its id is higher", () => {
    assert.deepEqual(idsOf(placing(ready([FIVE, FOUR], null), itemOf(7, 500))), [7, 5, 4]);
  });

  it("puts it after a row saved in the same millisecond when its id is lower", () => {
    assert.deepEqual(idsOf(placing(ready([FIVE, FOUR], null), itemOf(3, 400))), [5, 4, 3]);
  });

  it("puts an Item older than every row last when no page follows", () => {
    assert.deepEqual(idsOf(placing(ready([FIVE, FOUR], null), itemOf(1, 100))), [5, 4, 1]);
  });

  it("leaves an Item older than the last row out when a page that holds it is not read yet", () => {
    assert.deepEqual(idsOf(placing(ready([FIVE, FOUR], "400.4"), itemOf(1, 100))), [5, 4]);
    assert.deepEqual(
      idsOf(placing(ready([FOUR, FIVE], "oldest.500.5", OLDEST), itemOf(9, 900))),
      [4, 5],
    );

    const dated = ready([postedOf(1, 100, 900), postedOf(2, 900, 500)], "posted.500.2", POSTED);

    assert.deepEqual(idsOf(placing(dated, postedOf(3, 50, 100))), [1, 2]);
    assert.deepEqual(idsOf(placing(dated, postedOf(4, 999, null))), [1, 2]);
  });

  it("still places an Item newer than the last row when a page follows", () => {
    const list = ready([FIVE, FOUR], "400.4");
    const item = itemOf(9, 450);
    assert.deepEqual(idsOf(placing(list, item)), [5, 9, 4]);
    const saved = readyOf(withKnown(list, item, "new"));
    assert.deepEqual(idsOf(saved), [5, 9, 4]);
    assert.equal(saved.counts.total, 4);
    assert.equal(saved.counts.sources[0]?.count, 3);
    assert.equal(saved.next, "400.4");
    const repeated = readyOf(withKnown(saved, item, "new"));
    assert.deepEqual(idsOf(repeated), [5, 9, 4]);
    assert.equal(repeated.counts.total, 4);
    assert.deepEqual(idsOf(withKnown({ ...list, filters: SEARCH_A }, item, "new")), [5, 4]);
    assert.deepEqual(idsOf(withKnown(ready([FOUR, FIVE], null, OLDEST), item, "new")), [4, 5]);
  });
});

describe("a changed Item keeps the rows and the counts true", () => {
  it("replaces a listed Item in its place", () => {
    const list = renaming(ready([FIVE, FOUR], null));

    assert.deepEqual(idsOf(list), [5, 4]);
    assert.equal(readyOf(list).items[0]?.title, "Item 5, renamed");
    const separate = { ...readyOf(list), known: [FOUR, FIVE] };
    const progressed = readyOf(withReadingProgress(separate, 5, 40));
    assert.equal(progressed.items[0]?.readingProgress, 40);
    assert.equal(progressed.known.find((item) => item.id === 5)?.readingProgress, 40);
    assert.deepEqual(progressed.items[1], FOUR);
    const processing = { ...FIVE, status: "processing", reason: null, retry: null } as const;
    const pending = ready([processing, FOUR], null, SEARCH_A);
    const waiting = { ...processing, wait: { reason: "topic-busy", retryAt: 900 } } as const;
    const advanced = withReadingProgress(pending, 5, 75);
    const polled = readyOf(withRead(advanced, { ...waiting, readingProgress: 10 }));
    assert.equal(polled.items[0]?.readingProgress, 75);
    const old = { ...pending, items: [{ ...processing, readingProgress: 10 }], tail: null };
    const slow = readyOf(loaded(polled, old, pending.known));
    assert.equal(slow.items[0]?.readingProgress, 75);
    assert.deepEqual(slow.items[0]?.wait, waiting.wait);
    assert.equal(needsReload(pending, waiting), false);
    assert.deepEqual(readyOf(withRead(pending, waiting)).items[0]?.wait, waiting.wait);
    assert.equal(needsReload(pending, { ...processing, readingProgress: 50 }), false);
    assert.equal(needsReload(pending, FIVE), true);
  });

  it("moves the Source counts of an unfiltered list", () => {
    const list = withRead(ready([FIVE, FOUR], null), { ...FIVE, source: "x" });

    assert.deepEqual(readyOf(list).counts.sources, [
      { key: "reddit", count: 1 },
      { key: "x", count: 2 },
    ]);
  });

  it("leaves the counts of a filtered list to the next read, because the server counts them", () => {
    const list = withRead(ready([FIVE, FOUR], null, SEARCH_A), { ...FIVE, source: "x" });

    assert.deepEqual(readyOf(list).counts, COUNTS);
  });

  it("keeps an Item outside a filtered result out of its rows", () => {
    const list = moving(ready([FIVE, FOUR], null, SEARCH_A), itemOf(9, 450));

    assert.deepEqual(idsOf(list), [5, 4]);
    assert.deepEqual(readyOf(list).counts, COUNTS);
  });

  it("changes nothing for an Item the list does not know or for an answer equal to what it holds", () => {
    const list = ready([FIVE, FOUR], null);

    assert.equal(withRead(list, itemOf(8, 800)), list);
    assert.equal(withRead(list, FIVE), list);
  });
});

const rows = (ids: ReadonlyArray<number>) => ids.map((id) => itemOf(id, id * 100));
const first = (ids: ReadonlyArray<number>, next: string | null, filters = NO_SEARCH) => ({
  items: rows(ids),
  counts: COUNTS,
  next,
  filters,
  tail: null,
});

describe("the pages the browser reads join the list without repeating or skipping a row", () => {
  it("appends the next page, skips a row it already holds, and takes the new cursor", () => {
    const list = ready([FIVE, FOUR], "400.4", SEARCH_A);
    const overlap = [{ ...FOUR, title: "Older title" }, itemOf(3, 300)];
    const next = appended(
      list,
      page(overlap, null),
      { query: QUERY_A, cursor: "400.4" },
      list.known,
    );

    assert.deepEqual(idsOf(next), [5, 4, 3]);
    assert.equal(readyOf(next).next, null);
    assert.deepEqual(readyOf(next).items[1], FOUR);
    assert.deepEqual(new Set(next.known), new Set([FIVE, FOUR, itemOf(3, 300)]));

    const opened = { ...itemOf(3, 300), readingProgress: 20 };
    const reading = { ...list, known: [...list.known, opened] };
    const saved = readyOf(withReadingProgress(reading, 3, 80));
    const late = appended(
      saved,
      page([opened], null),
      { query: QUERY_A, cursor: "400.4" },
      reading.known,
    );

    assert.equal(readyOf(late).items[2]?.readingProgress, 80);
    assert.equal(late.known.find((item) => item.id === 3)?.readingProgress, 80);
  });

  it("drops a page that was read for another query or another cursor", () => {
    const list = ready([FIVE, FOUR], "400.4", SEARCH_A);

    assert.equal(
      appended(list, page([itemOf(3, 300)], null), { query: QUERY_B, cursor: "400.4" }, list.known),
      list,
    );
    assert.equal(
      appended(list, page([itemOf(3, 300)], null), { query: QUERY_A, cursor: "300.3" }, list.known),
      list,
    );
  });

  it("applies a failed or loading state of a page read only to the page it was for", () => {
    const list = ready([FIVE, FOUR], "400.4", SEARCH_A);

    assert.equal(moreOf(withMore(list, QUERY_A, "400.4", "failed")), "failed");
    assert.equal(moreOf(withMore(list, QUERY_A, "400.4", "loading")), "loading");
    assert.equal(withMore(list, QUERY_B, "400.4", "failed"), list);
    assert.equal(withMore(list, QUERY_A, "300.3", "loading"), list);
  });

  it("replaces the rows of a reload by Item id and keeps the Items it holds apart", () => {
    const apart = itemOf(9, 450);
    const before = withKnown(ready([FIVE, FOUR], null), apart);
    const edited = { ...FIVE, title: "Item 5, renamed" };
    const after = loaded(before, {
      items: [edited],
      counts: COUNTS,
      next: null,
      filters: SEARCH_A,
      tail: null,
    });

    assert.deepEqual(idsOf(after), [5]);
    assert.deepEqual(
      after.known.toSorted((a, b) => b.id - a.id).map(({ id, title }) => [id, title]),
      [
        [9, "Item 9"],
        [5, "Item 5, renamed"],
        [4, "Item 4"],
      ],
    );
    assert.equal(readFor(after, QUERY_A), true);
  });

  it("refreshes a deep list from its first page alone and keeps the loaded rows after that page in order", () => {
    const deep = ready(rows([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]), "100.1");
    const renamed = {
      ...first([11, 10, 9], "900.9"),
      items: [itemOf(11, 1100), itemOf(10, 1000), { ...itemOf(9, 900), title: "Item 9, renamed" }],
    };

    assert.equal(endCursor(deep, renamed), null);
    const refreshed = readyOf(loaded(deep, renamed));
    assert.deepEqual(idsOf(refreshed), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    assert.equal(refreshed.items[2]?.title, "Item 9, renamed");
    assert.equal(refreshed.next, "100.1");
    assert.deepEqual(idsOf(loaded(deep, first([10, 8, 7], "700.7"))), [10, 8, 7, 6, 5, 4, 3, 2, 1]);
    assert.deepEqual(idsOf(loaded(deep, first([10, 9, 8], null))), [10, 9, 8]);
    assert.equal(readyOf(loaded(deep, first([10, 9, 8], null))).next, null);

    const ended = ready(rows([1, 2, 3, 4, 5, 6]), null, OLDEST);
    const head = first([1, 2, 3], "oldest.300.3", OLDEST);
    const after = endCursor(ended, head);

    assert.equal(after, "oldest.600.6");
    const tail = { after: after ?? "", page: page([itemOf(6, 600), itemOf(7, 700)], null) };
    const grown = readyOf(loaded(ended, { ...head, tail }));
    assert.deepEqual(idsOf(grown), [1, 2, 3, 4, 5, 6, 7]);
    assert.equal(grown.next, null);
    const moved = { ...tail, after: "oldest.500.5" };
    assert.deepEqual(idsOf(loaded(ended, { ...head, tail: moved })), [1, 2, 3, 4, 5, 6]);
  });
});

describe("deleting an Item takes it out of the rows and of the Items the list knows", () => {
  it("removes it from both at once", () => {
    const list = withoutItem(ready([FIVE, FOUR], null), 5);

    assert.deepEqual(idsOf(list), [4]);
    assert.deepEqual(
      list.known.map(({ id }) => id),
      [4],
    );
  });
});
