import assert from "node:assert/strict";

import { describe, it } from "vitest";

import type { Item } from "../src/core/contract/item-wire.ts";
import { queryOf } from "../web/src/base/filters.ts";
import type { ListQuery } from "../web/src/base/filters.ts";
import { appended, loaded } from "../web/src/store/list-answers.ts";
import { readFor, withKnown, withCopy } from "../web/src/store/list-state.ts";
import type { ListState, Ready } from "../web/src/store/list-state.ts";
import {
  COUNTS,
  NO_SEARCH,
  OLDEST,
  idsOf,
  itemOf,
  ready,
  readyOf,
  since,
} from "./list-fixtures.ts";

const FIVE = itemOf(5, 500);
const FOUR = itemOf(4, 400);
const SEARCH_A: ListQuery = { ...NO_SEARCH, q: "a" };
const QUERY_A = queryOf(SEARCH_A);

const POSTED: ListQuery = { ...NO_SEARCH, sort: "posted-newest" };

const postedOf = (id: number, savedAt: number, postedAt: number | null): Item => ({
  ...itemOf(id, savedAt),
  postedAt,
});

const placing = (list: Ready, item: Item): ListState =>
  withCopy(withKnown(list, item), { ...item, title: "Item, renamed" }, "read");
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

describe("the pages the browser reads join the list without repeating or skipping a row", () => {
  it("appends the next page, skips a row it already holds, and takes the new cursor", () => {
    const list = ready([FIVE, FOUR], "400.4", SEARCH_A);
    const overlap = [{ ...FOUR, title: "Older title" }, itemOf(3, 300)];
    const next = appended(
      list,
      page(overlap, null),
      { query: QUERY_A, cursor: "400.4" },
      since(list),
    );

    assert.deepEqual(idsOf(next), [5, 4, 3]);
    assert.equal(readyOf(next).next, null);
    assert.deepEqual(readyOf(next).items[1], FOUR);
    assert.deepEqual(new Set(next.known), new Set([FIVE, FOUR, itemOf(3, 300)]));

    const opened = { ...itemOf(3, 300), readingProgress: 20 };
    const reading = { ...list, known: [...list.known, opened] };
    const saved = readyOf(withCopy(reading, { ...opened, readingProgress: 80 }, "write"));
    const late = appended(
      saved,
      page([opened], null),
      { query: QUERY_A, cursor: "400.4" },
      since(reading, 3),
    );

    assert.equal(readyOf(late).items[2]?.readingProgress, 80);
    assert.equal(late.known.find((item) => item.id === 3)?.readingProgress, 80);
  });

  it("replaces the rows of a reload by Item id and keeps the Items it holds apart", () => {
    const apart = itemOf(9, 450);
    const before = withKnown(ready([FIVE, FOUR], null), apart);
    const edited = { ...FIVE, title: "Item 5, renamed" };
    const after = loaded(
      before,
      {
        items: [edited],
        counts: COUNTS,
        next: null,
        filters: SEARCH_A,
      },
      since(before),
    );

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
});
