import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { FilterCounts } from "../src/core/contract/filter-counts-contract.ts";
import { ListItemSchema } from "../src/core/contract/item-wire.ts";
import type { ListItem as Item } from "../src/core/contract/item-wire.ts";
import { queryOf } from "../web/src/filters.ts";
import type { Filters } from "../web/src/filters.ts";
import {
  appended,
  loaded,
  readFor,
  withKnown,
  withMore,
  withRead,
  withoutItem,
} from "../web/src/list-state.ts";
import type { ListState, Ready } from "../web/src/list-state.ts";

const itemOf = (id: number, savedAt: number): Item =>
  ListItemSchema.parse({
    id,
    source: "reddit",
    kind: "reddit-post",
    normalizedUrl: `https://example.com/${String(id)}`,
    originalUrl: `https://example.com/${String(id)}`,
    savedAt,
    title: `Item ${String(id)}`,
    digestTitle: null,
    digestTopic: null,
    digestOutcome: "none",
    digestFailure: null,
    readingProgress: null,
    author: null,
    community: null,
    fetchedAt: null,
    fetch: null,
    xNote: null,
    readState: "unread",
    language: null,
    description: null,
    excerpt: null,
    articleWords: null,
    firstKept: null,
    highlightLine: null,
    summary: null,
    tags: [],
    stars: null,
    commentCount: null,
    wait: null,
    image: null,
    fillable: false,
    status: "ready",
    reason: null,
    retry: null,
  });

const FIVE = itemOf(5, 500);

const FOUR = itemOf(4, 400);

const COUNTS: FilterCounts = {
  providerSaved: false,
  total: 3,
  unread: 2,
  sources: [
    { key: "reddit", count: 2 },
    { key: "x", count: 1 },
  ],
  reads: [
    { key: "unread", count: 2 },
    { key: "read", count: 1 },
  ],
  topics: [],
  tags: [],
};

const NO_SEARCH: Filters = { q: "", source: null, read: null, topic: null, tag: null };

const SEARCH_A: Filters = { ...NO_SEARCH, q: "a" };

const SEARCH_B: Filters = { ...NO_SEARCH, q: "b" };

const QUERY_A = queryOf(SEARCH_A);

const QUERY_B = queryOf(SEARCH_B);

const ready = (items: ReadonlyArray<Item>, next: string | null, filters = NO_SEARCH): Ready => ({
  status: "ready",
  known: items,
  items,
  counts: COUNTS,
  loadedAt: 0,
  filters,
  next,
  more: "idle",
});

function readyOf(list: Readonly<ListState>): Readonly<Ready> {
  if (list.status !== "ready") assert.fail(`the list is ${list.status}`);

  return list;
}

const idsOf = (list: Readonly<ListState>): ReadonlyArray<number> =>
  readyOf(list).items.map(({ id }) => id);

const moreOf = (list: Readonly<ListState>) => readyOf(list).more;

const placing = (list: Ready, item: Item): ListState =>
  withRead(withKnown(list, item), { ...item, readState: "read" });

const reading = (list: Ready): ListState => withRead(list, { ...FIVE, readState: "read" });

const page = (items: ReadonlyArray<Item>, next: string | null) => ({ items, next });

describe("a read-state change places an Item that the list holds only apart, by its saved date and id", () => {
  it("puts it between the rows it sorts between", () => {
    assert.deepEqual(idsOf(placing(ready([FIVE, FOUR], null), itemOf(9, 450))), [5, 9, 4]);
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
  });

  it("still places an Item newer than the last row when a page follows", () => {
    assert.deepEqual(idsOf(placing(ready([FIVE, FOUR], "400.4"), itemOf(9, 450))), [5, 9, 4]);
  });
});

describe("a read-state change keeps the rows and the counts true", () => {
  it("replaces a listed Item in its place", () => {
    const list = reading(ready([FIVE, FOUR], null));

    assert.deepEqual(idsOf(list), [5, 4]);
    assert.equal(readyOf(list).items[0]?.readState, "read");
  });

  it("moves the unread and read counts of an unfiltered list", () => {
    const list = reading(ready([FIVE, FOUR], null));

    assert.equal(readyOf(list).counts.unread, 1);
    assert.deepEqual(readyOf(list).counts.reads, [
      { key: "unread", count: 1 },
      { key: "read", count: 2 },
    ]);
  });

  it("leaves the counts of a filtered list to the next read, because the server counts them", () => {
    const list = reading(ready([FIVE, FOUR], null, SEARCH_A));

    assert.deepEqual(readyOf(list).counts, COUNTS);
  });

  it("keeps an Item outside a filtered result out of its rows", () => {
    const list = placing(ready([FIVE, FOUR], null, SEARCH_A), itemOf(9, 450));

    assert.deepEqual(idsOf(list), [5, 4]);
    assert.deepEqual(readyOf(list).counts, COUNTS);
  });

  it("changes nothing for an Item the list does not know or for an answer equal to what it holds", () => {
    const list = ready([FIVE, FOUR], null);

    assert.equal(withRead(list, itemOf(8, 800)), list);
    assert.equal(withRead(list, FIVE), list);
  });
});

describe("the pages the browser reads join the list without repeating or skipping a row", () => {
  it("appends the next page, skips a row it already holds, and takes the new cursor", () => {
    const list = ready([FIVE, FOUR], "400.4", SEARCH_A);
    const next = appended(list, page([FOUR, itemOf(3, 300)], null), {
      query: QUERY_A,
      cursor: "400.4",
    });

    assert.deepEqual(idsOf(next), [5, 4, 3]);
    assert.equal(readyOf(next).next, null);
  });

  it("drops a page that was read for another query or another cursor", () => {
    const list = ready([FIVE, FOUR], "400.4", SEARCH_A);

    assert.equal(
      appended(list, page([itemOf(3, 300)], null), { query: QUERY_B, cursor: "400.4" }),
      list,
    );
    assert.equal(
      appended(list, page([itemOf(3, 300)], null), { query: QUERY_A, cursor: "300.3" }),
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
    });

    assert.deepEqual(idsOf(after), [5]);
    assert.deepEqual(
      after.known
        .map(({ id, title }) => [id, title])
        .toSorted(([left], [right]) => Number(left) - Number(right)),
      [
        [4, "Item 4"],
        [5, "Item 5, renamed"],
        [9, "Item 9"],
      ],
    );
    assert.equal(readFor(after, QUERY_A), true);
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
